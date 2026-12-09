import React, { useEffect, useRef, useState } from "react";
import GlobalTable from "../../common/table/GlobalTable";
import { useSelector, useDispatch } from "react-redux";
import { IndexCell } from "@/components/common/inputField/IndexCell";
import { buildTresmarkCrossPremiumTable } from "@/components/utils/generateColumnsData";
import { throttle } from "lodash";
import { useLocation } from "react-router-dom";
import { GetTresmarkCrossesPremiumsAPI } from "./TresmarkCrossesActions";

const TresmarkCrosses = () => {
  const dispatch = useDispatch();
  const location = useLocation();

  // ---------------- TABLE STATE ----------------
  const [dataSource, setDataSource] = useState([]);
  const [columnsData, setColumnsData] = useState([]);
  const [premiumsSettled, setPremiumsSettled] = useState(false);

  // refs to avoid stale closures in throttle
  const dataSourceRef = useRef([]);
  const pendingRatesRef = useRef([]); // buffered MQTT payloads (cleared after processing)
  const isTableInitialized = useRef(false);

  // ---------------- REDUX SELECTORS ----------------
  const allInstrumentForTreasuryData = useSelector(
    (state) => state.WatchListReducer.GetAllInstrumentForTreasury
  );
  const getAllTenorsRecords = useSelector(
    (state) => state.dealerReducer.getAllTenors
  );
  const tresmarkCrossPremiumRates = useSelector(
    (state) => state.RealtimeActionsSlice.tresmarkCrossPremiumRates
  );
  const GetTresmarkCrossesPremiums = useSelector(
    (state) => state.TresmarkCrossesSlicer.GetTresmarkCrossesPremiums
  );

  // ---------------- THROTTLED MQTT RATE UPDATE ----------------
  const throttledUpdateRef = useRef(
    throttle(() => {
      // table abhi build nahi hua -> pending rates ko rehne do (clear mat karo)
      if (!dataSourceRef.current.length) return;

      const pending = pendingRatesRef.current;
      if (!pending.length) return;

      // take the buffer and clear it so it doesn't grow forever / replay old data
      pendingRatesRef.current = [];

      const allRates = pending.flatMap(
        (payload) => payload?.crossesPremiumsRates ?? []
      );
      if (!allRates.length) return;

      const updated = dataSourceRef.current.map((row) => {
        let updatedRow = row;
        let changed = false;

        allRates.forEach((d) => {
          if (String(row.tenorID) !== String(d.tenorID)) return;

          const instrumentKey = Object.keys(row).find(
            (key) =>
              key.startsWith("InstrumentID_") &&
              String(row[key]) === String(d.instrumentID)
          );
          if (!instrumentKey) return;

          const currency = instrumentKey.replace("InstrumentID_", "");

          // copy row only once, only when something actually changes
          if (!changed) {
            updatedRow = { ...row };
            changed = true;
          }

          // sirf tab overwrite karo jab MQTT mein value aayi ho —
          // undefined/null se purani API value blank/0 na ho
          if (d.bidPremium != null) updatedRow[`bid_${currency}`] = d.bidPremium;
          if (d.askPremium != null) updatedRow[`ask_${currency}`] = d.askPremium;
        });

        return updatedRow;
      });

      dataSourceRef.current = updated;
      setDataSource(updated);
    }, 100)
  );

  // ---------------- FETCH ON MOUNT ----------------
  // premiumsSettled flips once the request has finished, whether it returned
  // rates, came back empty ("No Record Found") or failed — the table must be
  // built in all three cases, with zeros where there is no data.
  useEffect(() => {
    dispatch(GetTresmarkCrossesPremiumsAPI({})).finally(() =>
      setPremiumsSettled(true)
    );
  }, [dispatch]);

  // ---------------- INITIAL TABLE BUILD ----------------
  useEffect(() => {
    if (
      isTableInitialized.current ||
      !getAllTenorsRecords ||
      !allInstrumentForTreasuryData ||
      !premiumsSettled // ✅ API ka jawab aane tak wait karo (data khali ho to bhi build hoga)
    )
      return;

    try {
      const getAllTenorsData = { tenors: getAllTenorsRecords.tenors };
      const getAllInstrument = {
        instruments: allInstrumentForTreasuryData.forwardInstruments,
      };
      const { crossesPremiumsRates = [] } = GetTresmarkCrossesPremiums ?? {};

      const { rowData, columnsData: cols } = buildTresmarkCrossPremiumTable(
        3,
        crossesPremiumsRates,
        getAllTenorsData,
        getAllInstrument,
        IndexCell
      );

      if (rowData?.length) {
        isTableInitialized.current = true;
        dataSourceRef.current = rowData;
        setDataSource(rowData);
        setColumnsData(cols);

        // table banne se pehle jo MQTT rates aayi thi unhe ab apply karo
        if (pendingRatesRef.current.length) throttledUpdateRef.current();
      }
    } catch (error) {
      console.error("Error building Tresmark Crosses table:", error);
    }
  }, [
    allInstrumentForTreasuryData,
    getAllTenorsRecords,
    GetTresmarkCrossesPremiums,
    premiumsSettled,
  ]);

  // ---------------- BUFFER MQTT PAYLOADS + TRIGGER THROTTLE ----------------
  useEffect(() => {
    if (!tresmarkCrossPremiumRates) return;
    pendingRatesRef.current.push(tresmarkCrossPremiumRates);
    throttledUpdateRef.current();
  }, [tresmarkCrossPremiumRates]);

  // Cancel throttle on unmount only
  useEffect(() => {
    const fn = throttledUpdateRef.current;
    return () => fn.cancel();
  }, []);

  // ---------------- RENDER ----------------
  return (
    <section className="mb-3">
      <h6
        className={
          location.pathname.toLowerCase().includes("treasury")
            ? "flex-fill fs-4 fw-bold color-black mb-1 ff-roboto"
            : "fs-4 fw-bold color-primary"
        }
      >
        Tresmark Crosses Premium
      </h6>

      <div className="mt-3">
        <GlobalTable
          columns={columnsData}
          prefixCls={"Treasury_Forwards"}
          dataSource={dataSource}
          pagination={false}
          rowClassName={"striped-design"}
          bordered
          rowHoverBg={"#000"}
        />
      </div>
    </section>
  );
};

export default TresmarkCrosses;