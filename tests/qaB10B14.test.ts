// QA 14 Dec 2026: regression checks for B10-B14.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

// B10: commit.ts resolves backend table name for taWorkdayEvidence, and workdayChecks keeps suggestions exception version stable across status clicks.
const commitSrc = read("convex/ta/commit.ts");
assert.match(commitSrc, /const backend = TABLES\[op\.table\]\?\.backend \?\? op\.table;/, "commit resolves backend table name");
assert.match(commitSrc, /if \(backend === "jobPosts" \|\| backend === "profileSuggestions"\)/, "taWorkdayEvidence matches jobPosts/profileSuggestions");
const workdayChecksSrc = read("convex/lib/workdayChecks.ts");
assert.match(workdayChecksSrc, /suggestions: \[suggestionVersion\],/, "suggestions exception version does not churn on per-card status");

// B11: Research competitor evidence + error reporting, Benchmark-enabled Refine, narrowing re-tier + case-insensitive applyRefinement.
const researchSrc = read("src/lib/researchSearch.ts");
assert.match(researchSrc, /\[\.\.\.compHits, \.\.\.marketHits, \.\.\.aboutHits, \.\.\.siteHits\]/, "compEvidence includes client about/site hits");
assert.match(researchSrc, /Competitor summary could not be parsed\./, "unparseable competitor JSON sets modelNote");
const suggestionsView = read("apps/new-ui/src/app/openings/[id]/SuggestionsView.tsx");
assert.match(suggestionsView, /judged === 0 && BENCHMARKED\.length === 0 && round > 0/, "Refine allowed when Benchmark profiles are picked");
const actionsSrc = read("src/app/actions.ts");
assert.match(actionsSrc, /if \(wouldEmpty && dropping >= open\.length\)/, "only blocks when literally 0 matches remain");
assert.match(actionsSrc, /const retier = open\.map/, "narrowing re-tiers matches to priority and non-matches to screen");
assert.match(actionsSrc, /\.filter\(Boolean\),/, "narrowing drops empty urls before matching");
assert.match(actionsSrc, /if \(dropped\.size > 0\)/, "narrowing skips re-tier when dropped is empty");
const storeSrc = read("src/data/store.ts");
assert.match(storeSrc, /x\.name\.trim\(\)\.toLowerCase\(\) === needle/, "applyRefinement matches by name or URL case-insensitively");

// B12: setTask writes plan.undo; PlanReminders awaits snooze and omits Quiet 1 hour on draft approve nudge.
const planSrc = read("convex/ui/plan.ts");
assert.match(planSrc, /said: `\$\{task\.title\}: \$\{words\}`/, "setTask snapshots undo");
const remindersSrc = read("apps/new-ui/src/app/PlanReminders.tsx");
assert.match(remindersSrc, /last\.moment === "approve"/, "omits Quiet 1 hour on unapproved draft nudge");
assert.match(remindersSrc, /petSay\(r\.ok \? "done" : "failed", r\.message\)/, "Quiet 1 hour reports server result");

// B13: Snippets caption copy fallback + Copied state, direct gender chat commands, Poppins weights + selection bold + Ctrl+B.
const snippetsView = read("apps/new-ui/src/app/openings/[id]/SnippetsView.tsx");
assert.match(snippetsView, /@fontsource\/poppins\/400\.css/, "Poppins 400 imported for canvas weight contrast");
assert.match(snippetsView, /document\.execCommand\("copy"\)/, "caption copy has execCommand fallback");
assert.match(snippetsView, /copied \? "Copied" : "Copy caption for LinkedIn"/, "button shows Copied");
assert.match(snippetsView, /What should Gender say\?/, "bare 'change gender' prompts plainly");
assert.match(snippetsView, /Done — the gender is changed to \$\{val\}\./, "direct gender commands update card");
const snippetCanvas = read("apps/new-ui/src/app/openings/[id]/SnippetCanvas.tsx");
assert.match(snippetCanvas, /t\.setSelectionStyles\(patch, t\.selectionStart, t\.selectionEnd\)/, "restyle passes explicit selection bounds");
assert.match(snippetCanvas, /\(typing\.isEditing \|\| !inInput\)/, "Ctrl+B works while editing or with a text box selected");

// B14: agent2 detects one-person question on screen, resolves about by name or askedAboutId, and skips last.sql backfill.
const agent2Src = read("services/chip-search/agent2.ts");
assert.match(agent2Src, /const askedAboutId = namedOnScreen\.length === 1 \? namedOnScreen\[0\] : "";/, "detects single person named in newest turn");
assert.match(agent2Src, /Answer ONLY about them/, "steers prompt to single person");
assert.match(agent2Src, /const about = \(rawAbout && byId\.has\(rawAbout\) \? rawAbout : aboutByName\) \|\| askedAboutId;/, "resolves about by id, name, or askedAboutId");

console.log("qaB10B14: all checks passed");
