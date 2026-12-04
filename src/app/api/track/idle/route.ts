import { proxyWfhTrack } from "@/lib/wfhTrackerClient";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => proxyWfhTrack(req, "/api/track/idle");
export const POST = (req: Request) => proxyWfhTrack(req, "/api/track/idle", { requireAdmin: true, method: "POST" });
