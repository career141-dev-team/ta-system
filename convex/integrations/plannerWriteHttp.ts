/**
 * HTTP POST router for Capacity Planner writes under `/integrations/v1/planner/*`.
 *
 * Security & safety:
 * - Requires `CAPACITY_PLANNER_WRITE_TOKEN` (fails closed 503 if unset)
 * - Requires `PLANNER_API_WRITES_ENABLED=on` (fails closed 503 while off)
 * - Requires `PLANNER_API_ACTOR_EMAIL` naming an active TA user
 * - Requires `idempotency-key` header (or body.idempotencyKey) of 8..200 chars
 */

import { makeFunctionReference, type FunctionReference } from "convex/server";
import { httpAction } from "../_generated/server";
import { hasPartnerBearerToken } from "../lib/partnerReadAuth";

const queryRef = <Args extends Record<string, unknown>, Returns>(name: string) =>
  makeFunctionReference<"query", Args, Returns>(name) as unknown as FunctionReference<"query", "internal", Args, Returns>;
const mutRef = <Args extends Record<string, unknown>, Returns>(name: string) =>
  makeFunctionReference<"mutation", Args, Returns>(name) as unknown as FunctionReference<"mutation", "internal", Args, Returns>;

const recallRef = queryRef<{ idempotencyKey: string }, { answer: string; at: number } | null>("integrations/plannerWrite:recallWrite");
const actorRef = queryRef<{ email: string }, { id: string; fullName: string; role: string } | null>("integrations/plannerWrite:plannerActor");

const upsertClientRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerUpsertClient");
const createOpeningRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerCreateOpening");
const updateStateRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerUpdateOpeningState");
const updateTeamRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerUpdateTeam");
const publishWeekRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerPublishWeek");
const weekChangesRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerApplyWeekChanges");
const strategiesRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerSyncStrategies");
const syncLeaveRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerSyncLeave");
const shortlistRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerShortlistDecisions");
const appActionRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerApplicationAction");
const sendMsgRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerSendMessage");
const opsRelayRef = mutRef<Record<string, unknown>, unknown>("integrations/plannerWrite:plannerOpsRelay");

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });

export const plannerWriteRouter = httpAction(async (ctx, request) => {
  const expected = process.env.CAPACITY_PLANNER_WRITE_TOKEN;
  if (!expected) return json(503, { error: "Capacity Planner write token is not configured" });
  if (!(await hasPartnerBearerToken(request.headers.get("authorization"), expected))) {
    return json(401, { error: "Unauthorized" });
  }
  if ((process.env.PLANNER_API_WRITES_ENABLED ?? "").trim().toLowerCase() !== "on") {
    return json(503, { error: "Capacity Planner writes are switched off (PLANNER_API_WRITES_ENABLED)." });
  }

  const actorEmail = (process.env.PLANNER_API_ACTOR_EMAIL ?? "").trim();
  const actor = actorEmail ? await ctx.runQuery(actorRef, { email: actorEmail }) : null;
  if (!actor) return json(503, { error: "PLANNER_API_ACTOR_EMAIL is not configured to an active TA user." });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return json(400, { error: "Send a JSON body" });

  const headerKey = (request.headers.get("idempotency-key") ?? "").trim();
  const bodyKey = typeof body.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  const idempotencyKey = headerKey || bodyKey;
  if (idempotencyKey.length < 8 || idempotencyKey.length > 200) {
    return json(400, { error: "Every write requires an idempotency-key of 8 to 200 characters." });
  }

  const prior = await ctx.runQuery(recallRef, { idempotencyKey });
  if (prior) {
    try {
      return json(200, { ...(JSON.parse(prior.answer) as Record<string, unknown>), repeated: true });
    } catch {
      return json(200, { ok: true, repeated: true });
    }
  }

  const url = new URL(request.url);
  const sub = url.pathname.replace(/^\/integrations\/v1\/planner\/?/, "").replace(/\/+$/, "");

  try {
    if (sub === "clients") {
      return json(200, await ctx.runMutation(upsertClientRef, { ...body, idempotencyKey }));
    }
    if (sub === "openings") {
      return json(200, await ctx.runMutation(createOpeningRef, { ...body, idempotencyKey, actorId: actor.id }));
    }
    const stateMatch = /^openings\/([^/]+)\/state$/.exec(sub);
    if (stateMatch) {
      return json(200, await ctx.runMutation(updateStateRef, { ...body, openingId: stateMatch[1], idempotencyKey, actorId: actor.id }));
    }
    const teamMatch = /^openings\/([^/]+)\/team$/.exec(sub);
    if (teamMatch) {
      return json(200, await ctx.runMutation(updateTeamRef, { ...body, openingId: teamMatch[1], idempotencyKey, actorId: actor.id }));
    }
    const slMatch = /^openings\/([^/]+)\/shortlist-decisions$/.exec(sub);
    if (slMatch) {
      return json(200, await ctx.runMutation(shortlistRef, { ...body, openingId: slMatch[1], idempotencyKey, actorId: actor.id }));
    }
    const stratMatch = /^openings\/([^/]+)\/strategies$/.exec(sub);
    if (stratMatch) {
      return json(200, await ctx.runMutation(strategiesRef, { ...body, openingId: stratMatch[1], idempotencyKey, actorId: actor.id }));
    }
    const appMatch = /^applications\/([^/]+)\/action$/.exec(sub);
    if (appMatch) {
      return json(200, await ctx.runMutation(appActionRef, { ...body, applicationId: appMatch[1], idempotencyKey, actorId: actor.id }));
    }
    const weekMatch = /^weeks\/(\d+)\/publish$/.exec(sub);
    if (weekMatch) {
      return json(200, await ctx.runMutation(publishWeekRef, { ...body, week: Number(weekMatch[1]), idempotencyKey, actorId: actor.id }));
    }
    const weekChMatch = /^weeks\/(\d+)\/changes$/.exec(sub);
    if (weekChMatch) {
      return json(200, await ctx.runMutation(weekChangesRef, { ...body, week: Number(weekChMatch[1]), idempotencyKey, actorId: actor.id }));
    }
    if (sub === "leave") {
      return json(200, await ctx.runMutation(syncLeaveRef, { ...body, idempotencyKey }));
    }
    if (sub === "messages") {
      return json(200, await ctx.runMutation(sendMsgRef, { ...body, idempotencyKey, actorId: actor.id }));
    }
    if (sub === "ops-relay") {
      return json(200, await ctx.runMutation(opsRelayRef, { ...body, idempotencyKey, actorId: actor.id }));
    }
    return json(404, { error: "Unknown Capacity Planner write route" });
  } catch (err) {
    return json(422, { error: err instanceof Error ? err.message : "Write refused by TA System" });
  }
});
