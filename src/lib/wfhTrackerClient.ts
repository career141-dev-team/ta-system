import "server-only";
import { convexQuery } from "@/lib/convexServer";
import { currentUser } from "@/lib/session";
import type { User } from "@/data/types";
import { canUseTaTrack, canViewAllTaTrack } from "./wfhTrackRoles";

let cachedWfhConfig: { baseUrl: string; token: string; at: number } | null = null;
const CONFIG_CACHE_MS = 5 * 60 * 1000;

async function wfhConfig(): Promise<{ baseUrl: string; token: string }> {
  let baseUrl = (process.env.WFH_TRACKER_URL ?? "").trim().replace(/\/+$/, "");
  let token = (process.env.WFH_API_TOKEN ?? "").trim();
  if (baseUrl && token) return { baseUrl, token };

  if (cachedWfhConfig && Date.now() - cachedWfhConfig.at < CONFIG_CACHE_MS) {
    return { baseUrl: cachedWfhConfig.baseUrl, token: cachedWfhConfig.token };
  }

  const fromConvex = await convexQuery<{ url?: string; token?: string }>("ta/actor:wfhConfig").catch(() => null);
  baseUrl = baseUrl || (fromConvex?.url ?? "").trim().replace(/\/+$/, "");
  token = token || (fromConvex?.token ?? "").trim();
  if (!baseUrl || !token) {
    throw new Error("WFH Tracker API is not configured (WFH_TRACKER_URL, WFH_API_TOKEN).");
  }
  cachedWfhConfig = { baseUrl, token, at: Date.now() };
  return { baseUrl, token };
}

function serviceHeaders(user: User, token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    "x-actor-email": user.email.trim().toLowerCase(),
    "x-actor-role": canViewAllTaTrack(user.role) ? "admin" : "user",
  };
}

/**
 * Proxies an authenticated TA Track request from ta-system to wfh-tracker.
 * Clamps userId when the signed-in user is ta / ta_support, and blocks
 * admin-only endpoints for non-admin roles.
 */
export async function proxyWfhTrack(
  req: Request,
  upstreamPath: string,
  options?: { requireAdmin?: boolean; method?: "GET" | "POST" },
): Promise<Response> {
  const user = await currentUser();
  if (!user) return Response.json({ error: "Sign in to continue." }, { status: 401 });
  if (!canUseTaTrack(user.role)) return Response.json({ error: "Access denied." }, { status: 403 });
  const isAdmin = canViewAllTaTrack(user.role);
  if (options?.requireAdmin && !isAdmin) {
    return Response.json({ error: "Only admins, directors, and TA leads can access this view." }, { status: 403 });
  }

  let baseUrl: string, token: string;
  try {
    ({ baseUrl, token } = await wfhConfig());
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "WFH Tracker unavailable." }, { status: 503 });
  }

  const incoming = new URL(req.url).searchParams;
  const params = new URLSearchParams(incoming);
  if (!isAdmin) params.delete("userId");
  const qs = params.toString();
  const url = `${baseUrl}${upstreamPath}${qs ? `?${qs}` : ""}`;

  try {
    const method = options?.method ?? "GET";
    const res = await fetch(url, {
      method,
      cache: "no-store",
      headers: {
        ...serviceHeaders(user, token),
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      ...(method === "POST" ? { body: await req.text() } : {}),
      signal: AbortSignal.timeout(15000),
    });
    const body = await res.json().catch(() => ({ error: "Invalid response from WFH Tracker." }));
    return Response.json(body, { status: res.status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not reach WFH Tracker." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export interface WfhPerson {
  id: string;
  name: string;
  email?: string;
  active: boolean;
}

/** Fetches the WFH Tracker user list for admin / director / ta_lead dropdowns. */
export async function fetchWfhPeople(user: User): Promise<{ people: WfhPerson[]; error?: string }> {
  if (!canViewAllTaTrack(user.role)) return { people: [] };
  let baseUrl: string, token: string;
  try {
    ({ baseUrl, token } = await wfhConfig());
  } catch (error) {
    return { people: [], error: error instanceof Error ? error.message : "WFH Tracker unavailable." };
  }
  try {
    const res = await fetch(`${baseUrl}/api/users`, {
      cache: "no-store",
      headers: serviceHeaders(user, token),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !Array.isArray(data)) {
      return { people: [], error: (data as { error?: string } | null)?.error || "Could not load WFH Tracker users." };
    }
    return { people: data as WfhPerson[] };
  } catch (error) {
    return { people: [], error: error instanceof Error ? error.message : "Could not reach WFH Tracker." };
  }
}
