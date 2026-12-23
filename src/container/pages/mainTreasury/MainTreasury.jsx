import React, {
  useCallback,
  useEffect,
  useRef,
  startTransition,
  Suspense,
} from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  BlotterDataAPI,
  GetBlotterOutstandingDealsDataAPI,
  GetNOPDataAPI,
} from "@/components/features/blotter/BlotterActions";
import {
  getAllTreasuryInstrumentsApi,
  GetBankForwardForTreasuryApi,
  GetBankSpotForTreasuryApi,
  GetDiscountingRatesForTreasuryApi,
} from "@/components/features/SpotBranch/WatchlistAction";
import {
  getAllTenorsAction,
  GetVoltMeterStatusApi,
} from "../mainDealer/dealerActions";
import { setBlotterLoader } from "@/store/BlotterSlicer/BlotterSlicer";
import GlobalTabs from "@/components/common/tabs/Tabs";
import SectionLoader from "@/components/common/sectionLoader/SectionLoader";
import { setActiveTab } from "../mainCorporate/rfqModal/RFQSlicer";

// Lazy load the tab components
const LiveRates = React.lazy(() => import("./tabsContent/liveRates/LiveRates"));
const Forwards = React.lazy(() => import("./tabsContent/forwards/Forwards"));
const Discounting = React.lazy(() =>
  import("./tabsContent/discounting/Discounting")
);

const MainTreasury = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const activeTab = useSelector((state) => state.RFQReducer.activeTab);

  // Tabs whose data has already been requested — each tab loads its data the
  // first time it is opened, not all at once when the page mounts.
  const loadedTabsRef = useRef(new Set());
  const tenorsRequestedRef = useRef(false);

  const loadTabData = useCallback(
    (tab) => {
      if (loadedTabsRef.current.has(tab)) return;
      loadedTabsRef.current.add(tab);

      // tenors feed both Forwards and Discounting, so request them once
      const requestTenors = () => {
        if (tenorsRequestedRef.current) return;
        tenorsRequestedRef.current = true;
        dispatch(getAllTenorsAction({ navigate }));
      };

      startTransition(() => {
        if (tab === "Live Rates") {
          dispatch(GetBankSpotForTreasuryApi({ navigate }));

          if (import.meta.env.VITE_APP_INCLUDE_TREASURY === "true") {
            let Data = { sRow: 0, Length: 10 };

            dispatch(GetBlotterOutstandingDealsDataAPI({ navigate, Data }));
            dispatch(setBlotterLoader(true));
            dispatch(BlotterDataAPI({ navigate, Data }));
            dispatch(GetNOPDataAPI({ navigate }));
          }
        } else if (tab === "Forwards") {
          dispatch(GetBankForwardForTreasuryApi({ navigate }));
          requestTenors();
        } else if (tab === "Discounting") {
          dispatch(GetDiscountingRatesForTreasuryApi({ navigate }));
          requestTenors();
        }
      });
    },
    [dispatch, navigate]
  );

  useEffect(() => {
    const savedTab = localStorage.getItem("activeTreasuryTab") || "Live Rates";
    dispatch(setActiveTab(savedTab));

    startTransition(() => {
      // needed by every tab (cross/forward/discounting instruments) and the header volt meter
      dispatch(getAllTreasuryInstrumentsApi({ navigate }));
      if (import.meta.env.VITE_APP_INCLUDE_TREASURY === "true") {
        dispatch(GetVoltMeterStatusApi({ navigate }));
      }
    });

    // only the tab that is open right now loads its data up front
    loadTabData(savedTab);

    return () => {
      localStorage.removeItem("activeTreasuryTab")
    }
  }, []);

  const handleTabChange = (tabTitle) => {

    dispatch(setActiveTab(tabTitle)); // immediate UI update
    localStorage.setItem("activeTreasuryTab", tabTitle); // persist after reload
    loadTabData(tabTitle); // first visit to a tab loads its data
  };

  const tabsData = [
    {
      title: "Live Rates",
      content: (
        <div className='position-relative'>
          <Suspense fallback={<SectionLoader />}>
            <LiveRates />
          </Suspense>
        </div>
      ),
    },
    {
      title: "Forwards",
      content: (
        <div className='position-relative'>
          <Suspense fallback={<SectionLoader />}>
            <Forwards />
          </Suspense>
        </div>
      ),
    },
    {
      title: "Discounting",
      content: (
        <div className='position-relative'>
          <Suspense fallback={<SectionLoader />}>
            <Discounting />
          </Suspense>
        </div>
      ),
    },
  ];

  return (
    <GlobalTabs
      tabClass='mb-4'
      activeKey={activeTab}
      onTabChange={handleTabChange}
      tabs={tabsData}
    />
  );
};

export default MainTreasury;
