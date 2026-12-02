/**
 * GET /chip-settings - the Database chat's model and effort as set in this
 * deployment's environment variables (the Convex dashboard). The chip search
 * service reads it once a minute (2 Dec 2026). Model names only, no key needed.
 */
import { httpAction } from "./_generated/server";
import { chipSettingsFromEnv } from "./lib/search/chipSettings";

export const getHttp = httpAction(async () =>
  Response.json(chipSettingsFromEnv(process.env), { headers: { "cache-control": "no-store" } }),
);
