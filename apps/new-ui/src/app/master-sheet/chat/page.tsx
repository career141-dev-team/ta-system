import { Suspense } from "react";
import MasterSheetView from "../MasterSheetView";

export const metadata = { title: "Ask AURA - Master Sheet - TA System" };

// The Master Sheet chat (30 Nov 2026), now one step in from the library page (9 Dec 2026).
export default function Page() {
  return (
    <Suspense>
      <MasterSheetView />
    </Suspense>
  );
}
