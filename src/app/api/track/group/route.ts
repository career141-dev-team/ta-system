import { proxyWfhTrack } from "@/lib/wfhTrackerClient";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => proxyWfhTrack(req, "/api/track/group", { requireAdmin: true });
