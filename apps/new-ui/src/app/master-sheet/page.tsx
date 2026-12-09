import { Suspense } from "react";
import Library from "./Library";

export const metadata = { title: "Master Sheet - TA System" };

// Master Sheet (owner, 9 Dec 2026): the old SharePoint library, looked at the way
// Openings is - year tabs, position cards, the AURA chat at the bottom.
export default function Page() {
  return (
    <Suspense>
      <Library />
    </Suspense>
  );
}
