import React, {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  memo,
} from "react";
import { useSelector, shallowEqual } from "react-redux";
import GlobalTable from "../../../../../../components/common/table/GlobalTable";
import BidAmountBox from "../../../../../../components/common/bidAmountBox/BidAmountBox";
import { formatDateUTCToGMT } from "../../../../../../components/utils/timeFunction";
import SectionLoader from "@/components/common/sectionLoader/SectionLoader";
import {
  drainSpotFeed,
  hasPendingSpotFeed,
  subscribeSpotFeed,
} from "@/utils/spotFeedBuffer";

// ── Selectors ─────────────────────────────────────────────────────────────────
const selectCrossInstruments = (state) =>
  state.WatchListReducer.GetAllInstrumentForTreasury?.crossInstruments;
const selectWorldCrosses = (state) =>
  state.WatchListReducer.GetBankSpotForTreasury?.worldCrosses || [];
const selectWorldCurrencies = (state) =>
  state.WatchListReducer.GetBankSpotForTreasury?.worldCurrencies || [];
const selectIsLoading = (state) =>
  state.WatchListReducer.GetBankSpotForTreasurySpinner;

// ── Stable columns (defined once, never re-created) ───────────────────────────
const COLUMNS = [
  {
    key: "instrument",
    title: "Instrument",
    dataIndex: "instrumentName",
    width: 80,
    className: "color-hd fw-bold title-col text-nowrap roboto-13",
    render: (_, record) => (
      <span>{`${record.instrumentName}/${record.secondaryInstrumentName}`}</span>
    ),
  },
  {
    key: "crossBid",
    title: "Bid",
    dataIndex: "worldCrossBid",
    width: 80,
    align: "center",
    render: (_, record) => (
      <span className="d-flex justify-content-center align-items-center">
        <BidAmountBox
          applyClass="BidCardBox"
          bankSpot
          BidAmountValue={record.worldCrossBid}
        />
      </span>
    ),
  },
  {
    key: "crossOffer",
    title: "Offer",
    dataIndex: "worldCrossOffer",
    width: 80,
    align: "center",
    render: (_, record) => (
      <span className="d-flex justify-content-center align-items-center">
        <BidAmountBox
          applyClass="OfferCardBox"
          bankSpot
          BidAmountValue={record.worldCrossOffer}
        />
      </span>
    ),
  },
  {
    key: "currencyInstrument",
    title: "Instrument",
    dataIndex: "instrumentName",
    width: 80,
    className: "color-hd fw-bold title-col text-nowrap roboto-13",
  },
  {
    key: "currencyBid",
    title: "Bid",
    dataIndex: "worldCurBid",
    width: 80,
    align: "center",
    render: (_, record) => (
      <span className="d-flex justify-content-center align-items-center">
        <BidAmountBox
          applyClass="BidCardBox"
          bankSpot
          BidAmountValue={record.worldCurBid}
        />
      </span>
    ),
  },
  {
    key: "currencyOffer",
    title: "Offer",
    dataIndex: "worldCurOffer",
    width: 80,
    align: "center",
    render: (_, record) => (
      <span className="d-flex justify-content-center align-items-center">
        <BidAmountBox
          applyClass="OfferCardBox"
          bankSpot
          BidAmountValue={record.worldCurOffer}
        />
      </span>
    ),
  },
  {
    key: "time",
    title: "Time",
    dataIndex: "time",
    width: 80,
    className: "roboto-13",
    render: (text) =>
      text
        ? formatDateUTCToGMT(text).toTimeString().substring(0, 8)
        : "--:--:--",
  },
];

// ── Stable row key (no version — avoids DOM thrashing) ────────────────────────
const getRowKey = (record) =>
  `${record.instrumentID}-${record.secondaryInstrumentID}`;

// ── Pure feed applier — returns prevData (same ref) if nothing changed ────────
// crosses / spots are the latest buffered values, one per instrument.
const applyFeed = (crosses, spots, prevData) => {
  const crossByKey = new Map(
    crosses.map((c) => [`${c.instrumentID}_${c.secondaryInstrumentID}`, c])
  );
  const spotByInstrument = new Map(spots.map((s) => [s.instrumentID, s]));
  let changed = false;

  const next = prevData.map((item) => {
    let updated = item;

    const cross = crossByKey.get(
      `${item.instrumentID}_${item.secondaryInstrumentID}`
    );
    const spot = spotByInstrument.get(item.instrumentID);

    // Cross rate update — only when bid/ask really changed
    if (
      cross &&
      (Number(item.worldCrossBid) !== Number(cross.bid) ||
        Number(item.worldCrossOffer) !== Number(cross.ask))
    ) {
      updated = {
        ...updated,
        worldCrossBid: cross.bid,
        worldCrossOffer: cross.ask,
        time: cross.updateDateTime,
      };

      // instrumentID 21: the cross rate also drives the Parity/Currency
      // columns, even when there is no instrumentParitySpot.
      if (item.instrumentID === 21) {
        updated = {
          ...updated,
          worldCurBid: cross.bid,
          worldCurOffer: cross.ask,
          time: cross.updateDateTime,

        };
      }

      changed = true;
    }

    // Parity spot update for every instrument except 21
    if (
      spot &&
      item.instrumentID !== 21 &&
      (Number(updated.worldCurBid) !== Number(spot.bid) ||
        Number(updated.worldCurOffer) !== Number(spot.ask))
    ) {
      updated = {
        ...updated,
        worldCurBid: spot.bid,
        worldCurOffer: spot.ask,
        // time of the cross that came in the same message as this spot (as before);
        // a spot-only message has no cross, so fall back instead of crashing
        time: spot.updateDateTime ?? spot.updateDateTime ?? updated.time,
      };

      changed = true;
    }

    return updated;
  });

  return changed ? next : prevData;
};

// ── Component ─────────────────────────────────────────────────────────────────
const BankSpot = memo(() => {
  const crossInstruments = useSelector(selectCrossInstruments, shallowEqual);
  const worldCrosses = useSelector(selectWorldCrosses, shallowEqual);
  const worldCurrencies = useSelector(selectWorldCurrencies, shallowEqual);
  const isLoading = useSelector(selectIsLoading);

  const [processedData, setProcessedData] = useState([]);

  const rafRef = useRef(null);
  const rowsReadyRef = useRef(false); // base rows exist, so buffered feed can be applied

  // ── Build base rows from static Redux data ────────────────────────────────
  const enrichedData = useMemo(() => {
    if (!crossInstruments?.length) return [];

    return crossInstruments.map((instrument) => {
      const matchedCross = worldCrosses.find(
        (wc) =>
          wc.instrumentID === instrument.instrumentID &&
          wc.secondaryInstrumentID === instrument.secondaryInstrumentID
      );
      const matchedCurrency = worldCurrencies.find(
        (wc) => wc.instrumentID === instrument.instrumentID
      );
      const isGold = instrument.instrumentID === 21;

      return {
        instrumentID: instrument.instrumentID,
        secondaryInstrumentID: instrument.secondaryInstrumentID,
        instrumentName: instrument.instrumentName,
        secondaryInstrumentName: instrument.secondaryInstrumentName,
        time: matchedCross?.time ?? "",
        worldCrossBid: matchedCross?.bid ?? 0,
        worldCrossOffer: matchedCross?.offer ?? 0,
        worldCurBid: isGold ? (matchedCross?.bid ?? 0) : (matchedCurrency?.bid ?? 0),
        worldCurOffer: isGold ? (matchedCross?.offer ?? 0) : (matchedCurrency?.offer ?? 0),
      };
    });
  }, [crossInstruments, worldCrosses, worldCurrencies]);

  // ── Feed buffer → table (one drain per animation frame) ───────────────────
  // Dashboard pushes every TREASURY_SPOT_RATES_FEED message into spotFeedBuffer,
  // which keeps the latest cross/spot per instrument. Draining it here applies
  // all of them together, so a message for one instrument can't be overwritten
  // by a message for another.
  const scheduleDrain = useCallback(() => {
    // ✅ Only schedule one RAF per frame
    if (rafRef.current) return;

    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      // keep values buffered until the base rows exist
      if (!rowsReadyRef.current || !hasPendingSpotFeed()) return;

      const { crosses, spots } = drainSpotFeed();
      setProcessedData((prev) => applyFeed(crosses, spots, prev));
    });
  }, []);

  useEffect(() => subscribeSpotFeed(scheduleDrain), [scheduleDrain]);

  // Sync enriched base data → processedData (static data changes only)
  useEffect(() => {
    if (enrichedData.length > 0) {
      rowsReadyRef.current = true;
      setProcessedData(enrichedData);
      // apply anything the feed buffered before the rows were ready
      scheduleDrain();
    }
  }, [enrichedData, scheduleDrain]);

  // ── Cleanup RAF on unmount ────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="bank-spot-container">
      <div className="box-header bg-primary-orange px-3">
        <div className="text-start color-white fw-bold fs-6">Bank Spot</div>
      </div>

      <div className="mb-2 h-100 position-relative">
        <GlobalTable
          columns={COLUMNS}
          dataSource={processedData}
          rowKey={getRowKey}
          prefixCls="BankSpot_Table"
          pagination={false}
          scroll={{ x: "max-content", y: 245 }}
          loading={isLoading}
        />
        {isLoading && <SectionLoader />}
      </div>
    </div>
  );
});

export default BankSpot;