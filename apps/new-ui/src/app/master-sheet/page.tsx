import { Suspense } from "react";
import MasterSheetView from "./MasterSheetView";

export const metadata = { title: "Master Sheet - TA System" };

// Master Sheet (owner, 30 Nov 2026): the old L lists, for everyone. The board and its
// tab are the app's (src/app/Board.tsx). Suspense: the chat list reads today's date,
// which Cache Components refuses to freeze into the prerender.
export default function Page() {
  return (
    <Suspense>
      <MasterSheetView />
    </Suspense>
  );
}
