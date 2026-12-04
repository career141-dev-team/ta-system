import { redirect } from "next/navigation";
import { primeStore } from "@/data/prime";
import { getCurrentUser } from "@/lib/session";
import { canUseTaTrack, canViewAllTaTrack } from "@/lib/wfhTrackRoles";
import { fetchWfhPeople } from "@/lib/wfhTrackerClient";
import { TaTrackDashboard } from "./TaTrackDashboard";

export const dynamic = "force-dynamic";

export default async function TaTrackPage() {
  await primeStore();
  const user = await getCurrentUser();
  if (!canUseTaTrack(user.role)) redirect("/unavailable");

  const canViewAll = canViewAllTaTrack(user.role);
  const { people, error } = canViewAll ? await fetchWfhPeople(user) : { people: [], error: undefined };

  return (
    <TaTrackDashboard
      people={people}
      selfId=""
      selfName={user.name}
      canViewAll={canViewAll}
      loadError={error}
    />
  );
}
