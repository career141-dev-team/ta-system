/**
 * New AURA speed (2 Dec 2026): views kept alive but hidden inside an opening stop their
 * live backend reads and keep their last answer. Read from the source (the new UI's
 * code is never imported here - the app image leaves apps/ out).
 */
import assert from "node:assert/strict";
import fs from "node:fs";

let n = 0;
const ok = (l: string, f: () => void) => { f(); n++; console.log(`  ok   ${l}`); };
const read = (p: string) => fs.readFileSync(p, "utf8");
const backend = read("apps/new-ui/src/lib/backend.tsx");
const opening = read("apps/new-ui/src/app/openings/[id]/OpeningView.tsx");

ok("a paused read asks the backend for nothing", () => {
  assert.ok(backend.includes('useQuery(query, paused || args === "skip" ? "skip"'));
});
ok("a paused or returning read keeps its last answer for the same arguments and person", () => {
  assert.ok(/held\.current\?\.key === key\) answer = held\.current\.answer/.test(backend));
  assert.ok(backend.includes("viewed?.id"), "the person viewed is part of the key");
  assert.ok(backend.includes("!paused && args !== \"skip\") held.current"), "only live answers are held");
});
ok("a paused read does not keep the loading bar running", () => {
  assert.ok(backend.includes('useBusy(!paused && args !== "skip" && answer === undefined)'));
});
ok("every hidden view and the hidden opening page are paused", () => {
  assert.ok(opening.includes("<PauseReads when={v !== view}>"));
  assert.ok(opening.includes('<PauseReads when={view !== "overview"}>{overview}</PauseReads>'));
});

console.log(`\n${n} passed, 0 failed`);
