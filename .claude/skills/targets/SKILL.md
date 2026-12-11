---
name: targets
description: Daily targets (Targets nav item, "targets", "daily CV target", "LinkedIn links target", "L's target") - a TA lead or admin sets, per TA per opening, CVs per day and LinkedIn links (Excel sheet) per day; the TA sees them with today's progress inside the opening and on the dashboard. Use when changing, debugging or extending targets.
---

# Targets

## Scope and boundaries

In this skill: the `taTargets` table, `convex/ta/targets.ts`, the `/targets` page, the targets table on the opening Overview and on the TA dashboard.
Neighbours: seats and openings /openings; the Excel sheet (`linkVault`) /excel-tables; shortlisting /sets-shortlist; workday checks /workday.

## How it works now

- One row per (job, TA) in `taTargets`: `cvsPerDay`, `linksPerDay`, `setBy`, `updatedAt`. Same numbers every day until changed; no date ranges.
- Progress is today (Colombo day, `colomboDayStart`): CVs = `applications` the TA shortlisted on that job today (`by_workday_owner`, `shortlistedAt`); links = `linkVault` rows the TA added today (`by_workday_added`). These are the counts the workday checks use.
- Rows are built only for active recruiter seats (`jobAssignments`, primary/supporting). A TA with no target row shows "no target set".

## UI surface

- Top nav "Targets" (`src/components/TopNav.tsx`) for `admin` and `ta_lead`; page `src/app/targets/page.tsx` groups by TA, editable.
- Opening Overview (`src/app/openings/[id]/page.tsx`): "Your targets" for a TA (own row), "Targets" for lead/admin (every TA on the job, editable).
- TA dashboard (`src/app/page.tsx`): "Your targets today". Shared table: `src/components/TargetsTable.tsx`.

## Backend wiring

`ta/targets:board` (lead/admin, all), `mine`, `forJob` (lead/admin see all TAs, a TA only self), `set` (mutation). Web wrappers `targetsBoard/targetsMine/targetsForJob` in `src/data/convex/backend.ts`; server action `setTargets` in `src/app/actions.ts`. Non-Convex (local in-memory) mode shows no targets.

## Access and roles

`maySetTargets` in `convex/lib/targetsAccess.ts` (uses `deskRole`, so leads stored as ta_manager/senior_ta count). Directors are not included. The `/targets` page checks the web role as well as the backend.

## Invariants and safety

Targets are whole numbers 0-1000 (`cleanTarget`). `set` refuses a TA not on the job's team. Targets never message candidates.

## Known quirks, gaps and unverified items

- CVs count shortlisted today, not "sent to the Director" (the EOD effort rule); the two can differ until the EOD is sent (unverified with the owner).
- Soft-deleted (binned) openings are not filtered out of the board (unverified).
- No history of past days' progress.

## How to change it safely

Keep counting rules in sync with `convex/ta/workdays.ts`. Schema change reaches live only through the release pipeline.

## History
- 2026-12-11 `sanjeev200009/opening-targets`: the new UI's opening page shows targets. Under the ATS / Headhunting lists the rings read today's totals of every TA's daily target (`ui/opening:targets`, now also `canSet` = `maySetTargets`), one card per TA with CVs and LinkedIn done / target. A green "Targets today · scroll down" pill at the foot of the lists scrolls there (arrow bobs until the person has reached them once, `ta-ui:targets-seen`; hidden while they are on screen). A TA Lead / admin presses Set targets and types CVs per day + LinkedIn per day per TA; saved through new `ui/opening:setTargets`, which calls `ta/targets:set` for each row (its own rules: lead/admin, 0-1000, TA on the team). A TA sees only their own card.
- 2026-12-01 `sanjeev200009/ai-cost-cap`: $5 a day on the Anthropic API (owner). One stored total per Colombo day (table `apiSpend`, `convex/aiSpend.ts`; rule and Haiku price in `convex/lib/aiSpend.ts`). The app (`src/lib/apiSpend.ts`, admin key), the backend's Haiku client (`convex/lib/llm.ts`, through POST `/ai-spend` with `C141_CLAUDE_BRIDGE_SECRET`) and the new UI's LinkedIn web search read it before each call and add the cost after. Over $5, or when the total cannot be read, text calls answer with DeepSeek through OpenRouter and searches with SearXNG. `C141_AI_DAILY_USD` may lower the cap, never raise it. Haiku only: the old `callAnthropic` research path no longer reads `C141_MODEL`. Not counted: the Database chat service (its own $10 a day).

3 Nov: added.

<!-- skill-meta
verified-commit: 674db1c3
verified-hash: 73ca5543638b65d2e2787bcdd606942abee8456c
verified-date: 2026-12-11
sources:
  convex/ta/targets.ts
  convex/lib/targetsAccess.ts
  src/app/targets/**
  src/components/TargetsTable.tsx
  tests/targets.test.ts
-->
