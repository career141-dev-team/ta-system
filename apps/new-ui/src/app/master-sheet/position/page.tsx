import { Suspense } from "react";
import Position from "./Position";

export const metadata = { title: "Master Sheet position - TA System" };

// One old position, like an opening page (9 Dec 2026). The id rides in ?id= so the
// static build needs no list of positions.
export default function Page() {
  return (
    <Suspense>
      <Position />
    </Suspense>
  );
}
