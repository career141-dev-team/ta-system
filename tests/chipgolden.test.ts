/**
 * The chip search against the golden set (tests/chipsearch/golden.ts): invented
 * people, queries with known right answers, no AI and no network.
 *
 * It prints one table per mode and fails only if the averages fall below the
 * floors set from the 7 Dec 2026 baseline, so a change that makes the search
 * worse is caught and a change that makes it better is visible in the numbers.
 * Queries with a known gap are shown, not counted in the floors. When a change
 * improves the numbers, raise the floors in the same pull request.
 *
 *   npm test -- chipgolden
 */
import { runGolden, type Row, type Mode } from "./chipsearch/golden";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};
const pct = (x: number) => `${Math.round(x * 100)}%`.padStart(4);
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / (a.length || 1);

// Averages over the queries without a known gap, from the baseline run (7 Dec 2026).
const FLOORS: Record<Mode, { atK: number; found: number; traps10: number }> = {
  // Measured 7 Dec 2026: rules 100% / 100% / 0.0, oracle 96% / 100% / 0.2. The floors leave room for noise, not for a real drop.
  rules: { atK: 0.9, found: 0.95, traps10: 1 },
  oracle: { atK: 0.9, found: 0.95, traps10: 1 },
};

for (const mode of ["rules", "oracle"] as Mode[]) {
  console.log(`\nmode: ${mode}\n  query                                                          fit  first10  all  traps10`);
  const rows: Row[] = await runGolden(mode);
  for (const r of rows) console.log(`  ${r.id} ${r.text.slice(0, 56).padEnd(56)} ${String(r.truthN).padStart(4)}  ${pct(r.atK)}    ${pct(r.found)}  ${String(r.traps10).padStart(3)}${r.gap ? `   gap: ${r.gap}` : ""}`);
  const counted = rows.filter((r) => !r.gap);
  const avg = { atK: mean(counted.map((r) => r.atK)), found: mean(counted.map((r) => r.found)), traps10: mean(counted.map((r) => r.traps10)) };
  console.log(`  average over ${counted.length} queries: first10 ${pct(avg.atK)}, all ${pct(avg.found)}, traps in top 10 ${avg.traps10.toFixed(1)}`);
  ok(`${mode}: first-10 precision at least ${pct(FLOORS[mode].atK)}`, avg.atK >= FLOORS[mode].atK);
  ok(`${mode}: found at least ${pct(FLOORS[mode].found)} of who fits`, avg.found >= FLOORS[mode].found);
  ok(`${mode}: no more than ${FLOORS[mode].traps10} near misses in the top 10 on average`, avg.traps10 <= FLOORS[mode].traps10);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
