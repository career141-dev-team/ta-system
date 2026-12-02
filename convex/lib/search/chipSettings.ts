/**
 * Which model and effort the Database chat runs on, switched from the Convex
 * dashboard's environment variables (2 Dec 2026, owner: "switch Sonnet or Haiku
 * from the dashboard, no PR, no server"). The backend's GET /chip-settings
 * (convex/chipSettings.ts) answers these three from its env; the chip search
 * service (services/chip-search/server.ts) reads it once a minute. Pure: both
 * sides run the same check, so a typo in the dashboard can never reach a model
 * call - it is left out and the service keeps its own value.
 *
 * The answer holds only model names and an effort word, nothing secret, so the
 * route needs no key.
 */

export interface ChipSettings {
  /** The first (backup) agent's model. */
  agentModel?: string;
  /** The query agent's model. */
  agent2Model?: string;
  /** The query agent's thinking effort. */
  agent2Effort?: "low" | "medium" | "high";
  /** The fast search path (3 Dec 2026): off, test (admins only) or on for everyone. */
  fast?: "off" | "test" | "on";
}

const MODEL = /^claude-[a-z0-9-]{3,40}$/;
const EFFORTS = new Set(["low", "medium", "high"]);

/** Only well-formed values; anything else is left out. */
export function cleanChipSettings(raw: unknown): ChipSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const word = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
  const out: ChipSettings = {};
  const a = word(r.agentModel);
  const b = word(r.agent2Model);
  const e = word(r.agent2Effort);
  if (MODEL.test(a)) out.agentModel = a;
  if (MODEL.test(b)) out.agent2Model = b;
  const f = word(r.fast);
  if (f === "off" || f === "test" || f === "on") out.fast = f;
  if (EFFORTS.has(e)) out.agent2Effort = e as ChipSettings["agent2Effort"];
  return out;
}

/** The dashboard's env names: the same as the service's own, so one name means one thing. */
export function chipSettingsFromEnv(env: Record<string, string | undefined>): ChipSettings {
  return cleanChipSettings({
    agentModel: env.CHIP_AGENT_MODEL,
    agent2Model: env.CHIP_AGENT2_MODEL,
    agent2Effort: env.CHIP_AGENT2_EFFORT,
    fast: env.CHIP_FAST,
  });
}
