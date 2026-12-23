import React, { lazy, Suspense } from "react";
import SectionLoader from "@/components/common/loader/SectionLoader";

const isDealerOrIsTreasury =
  import.meta.env.VITE_APP_INCLUDE_DEALER === "true" ||
  import.meta.env.VITE_APP_INCLUDE_TREASURY === "true";

// Created once at module level. Creating lazy() inside the component made a brand
// new component type on every render, so the tables remounted (and re-suspended)
// each time the parent re-rendered, e.g. on every tab switch.
const TresmarkCrosses = isDealerOrIsTreasury
  ? lazy(() => import("@/components/features/tresmarkCrosses/TresmarkCrosses"))
  : null;

const BankForwards = isDealerOrIsTreasury
  ? lazy(() =>
      import(
        "@/container/pages/mainTreasury/tabsContent/forwards/bankForwards/BankForwards"
      )
    )
  : null;

const Forwards = () => {
  return (
    <>
      {" "}
      <Suspense fallback={<SectionLoader />}>
        <BankForwards />
      </Suspense>
      <Suspense fallback={<SectionLoader />}>
        <TresmarkCrosses />
      </Suspense>
    </>
  );
};

export default Forwards;
