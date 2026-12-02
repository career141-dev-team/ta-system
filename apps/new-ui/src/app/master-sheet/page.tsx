import MasterSheetView from "./MasterSheetView";

export const metadata = { title: "Master Sheet - TA System" };

// Master Sheet (owner, 30 Nov 2026): the old L lists, for everyone. The board and its
// tab are the app's (src/app/Board.tsx).
export default function Page() {
  return <MasterSheetView />;
}
