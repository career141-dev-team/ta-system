/**
 * HTTP router for Capacity Planner read-only endpoints under `/integrations/v1/planner/*`.
 * Authenticated with `CAPACITY_PLANNER_READ_TOKEN` (fails closed 503 if unset).
 */

import { makeFunctionReference, type FunctionReference } from "convex/server";
import { httpAction } from "../_generated/server";
import { hasPartnerBearerToken } from "../lib/partnerReadAuth";

const ref = <Args extends Record<string, unknown>, Returns>(name: string) =>
  makeFunctionReference<"query", Args, Returns>(name) as unknown as FunctionReference<
    "query",
    "internal",
    Args,
    Returns
  >;

const peopleRef = ref<{ activeOnly?: boolean }, unknown[]>("integrations/plannerRead:plannerPeople");
const openingsRef = ref<{ status?: string; limit?: number }, unknown[]>("integrations/plannerRead:plannerOpenings");
const workdaysRef = ref<{ date: string }, unknown[]>("integrations/plannerRead:plannerWorkdays");
const linksRef = ref<{ openingId: string; limit?: number }, unknown>("integrations/plannerRead:plannerLinks");
const appsRef = ref<{ openingId?: string; stage?: string; since?: number; limit?: number }, unknown>(
  "integrations/plannerRead:plannerApplications",
);
const strategiesRef = ref<{ openingId?: string }, unknown>("integrations/plannerRead:plannerStrategies");
const eventsRef = ref<{ after?: number; limit?: number }, unknown>("integrations/plannerRead:plannerEventsAfter");

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

export const plannerReadRouter = httpAction(async (ctx, request) => {
  const expected = process.env.CAPACITY_PLANNER_READ_TOKEN;
  if (!expected) return json(503, { error: "Capacity Planner read integration is not configured" });
  const ok = await hasPartnerBearerToken(request.headers.get("authorization"), expected);
  if (!ok) return json(401, { error: "Unauthorized" });

  const url = new URL(request.url);
  const sub = url.pathname.replace(/^\/integrations\/v1\/planner\/?/, "").replace(/\/+$/, "");

  if (sub === "people") {
    const activeOnly = url.searchParams.get("active") === "true";
    return json(200, await ctx.runQuery(peopleRef, activeOnly ? { activeOnly: true } : {}));
  }
  if (sub === "openings") {
    const status = url.searchParams.get("status") || undefined;
    const limit = Number(url.searchParams.get("limit")) || undefined;
    return json(200, await ctx.runQuery(openingsRef, { ...(status ? { status } : {}), ...(limit ? { limit } : {}) }));
  }
  if (sub === "workdays") {
    const date = url.searchParams.get("date") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json(400, { error: "date=YYYY-MM-DD is required" });
    return json(200, await ctx.runQuery(workdaysRef, { date }));
  }
  if (sub === "links") {
    const openingId = url.searchParams.get("openingId") ?? "";
    if (!openingId) return json(400, { error: "openingId is required" });
    const limit = Number(url.searchParams.get("limit")) || undefined;
    return json(200, await ctx.runQuery(linksRef, { openingId, ...(limit ? { limit } : {}) }));
  }
  if (sub === "applications") {
    const openingId = url.searchParams.get("openingId") || undefined;
    const stage = url.searchParams.get("stage") || undefined;
    const since = Number(url.searchParams.get("since")) || undefined;
    const limit = Number(url.searchParams.get("limit")) || undefined;
    return json(
      200,
      await ctx.runQuery(appsRef, {
        ...(openingId ? { openingId } : {}),
        ...(stage ? { stage } : {}),
        ...(since ? { since } : {}),
        ...(limit ? { limit } : {}),
      }),
    );
  }
  if (sub === "strategies") {
    const openingId = url.searchParams.get("openingId") || undefined;
    return json(200, await ctx.runQuery(strategiesRef, openingId ? { openingId } : {}));
  }
  if (sub === "events") {
    const after = Number(url.searchParams.get("after")) || 0;
    const limit = Number(url.searchParams.get("limit")) || 200;
    return json(200, await ctx.runQuery(eventsRef, { after, limit }));
  }

  return json(404, { error: "Unknown Capacity Planner read route" });
});
