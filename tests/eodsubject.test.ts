/**
 * A set goes under its own client's subject (16 Dec 2026). The new email screen
 * sent four real sets under its sample opening's "PGP GLASS - SAP ..." subject;
 * the TAs re-sent them from Outlook and the Director's replies lost their set.
 * The send now refuses a subject that does not name the client, and the screen
 * never falls back to the sample subject when signed in.
 */
import { readFileSync } from "node:fs";
import { subjectNamesClient } from "../src/lib/eod-format";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean) => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "  ok  " : "  FAIL"} ${l}`);
};

// ── the send's guard ────────────────────────────────────────────────────────
ok("the sample subject is refused for CKDL", !subjectNamesClient("SET 1 - PGP GLASS - SENIOR MANAGER — SAP BUSINESS TRANSFORMATION - 1 CV", "CKDL"));
ok("the app's own subject passes", subjectNamesClient("SET 2 - CKDL - GENERAL MANAGER OPERATIONS - BANGLADESH - 4 CVs", "CKDL"));
ok("a client with a dash in its name passes", subjectNamesClient("SET 1 - DELMO - HOLDING - OPERATIONS ANALYST - 3 CVs", "DELMO - HOLDING"));
ok("one word of a longer name is enough", subjectNamesClient("SET 1 - Doreen - Bangladesh - Head of Marketing - 1 CV", "DOREEN APPAREL"));
ok("brackets and case do not matter", subjectNamesClient("SET 2 - Q Collection - Manager Cutting - 3 CVs", "Q COLLECTION (SL)"));
ok("a revised email passes", subjectNamesClient("REVISED - SET 1 - AVERY DENNISON - HEAD OF HR - 7 CVs", "Avery Dennison"));
ok("a daily activity subject passes", subjectNamesClient("BAIRAHA FARMS - FINANCE MANAGER - DAILY ACTIVITY", "Bairaha Farms"));
ok("Ltd / Pvt alone do not count as the client", !subjectNamesClient("SET 1 - OTHER LTD - CFO - 1 CV", "Lanka Tiles (Pvt) Ltd"));
ok("a part of a word is not the client", !subjectNamesClient("SET 1 - CKDLX - GM - 1 CV", "CKDL"));
ok("a client name with no usable word never blocks", subjectNamesClient("anything", "Ltd"));

// ── the screen ──────────────────────────────────────────────────────────────
const view = readFileSync("apps/new-ui/src/app/openings/[id]/DailyEmailView.tsx", "utf8");
ok("the send uses the one subject rule", /^\s*subject,\r?$/m.test(view) && !/subject: mail\.subject \?\? autoSubject/.test(view));
ok("signed in, the sample subject is never the fallback", /if \(!signedIn\) return autoSubject\(n\);/.test(view));
ok("the backend's subject is no longer copied only into drafts without rows", !/subject: m\.subject \?\? e\.subject/.test(view));
ok("Send waits for the subject", /left\.push\("the subject \(the email is still loading\)"\)/.test(view));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
