# Fix plan: daily emails not sending, Scoops losing earlier CVs, editing scoop details

Written 10 Dec 2026 on `main` at `7604a5e4`; revised the same day after checking the
Antigravity audit claim by claim against the code. **Nothing has been changed yet.**
Every step that reads or writes the live system waits for an owner's go-ahead
(Sanjeev or Binath), given in the conversation, each time.

The three problems:

1. **Midday and End of day (EOD) emails do not send** from the new UI.
2. **Scoops inside an opening:** a TA drops 2 CVs with *Choose CVs*, then 2 more, and the
   new 2 take the place of the earlier 2. All 4 must show.
3. **Each scoop must be editable** (its details) **and movable into the Pipeline.**

---

## 1. What the code shows (checked, not assumed)

### 1.1 Emails: two bugs found for certain, one cause still to check on live

| Finding | Checked in | Effect |
|---|---|---|
| **Every Midday from the new UI is refused.** The new UI's *Add midday* only makes a browser-side draft (`addMidday`, `DailyEmailView.tsx:545`) and the send never posts `dailyDraftId` / `dailyDraftRevision` (`DailyEmailView.tsx:797-819`). `ta/dailyEmails:begin` refuses any midday without its draft row (`convex/ta/dailyEmails.ts:261-262`). | read both | The TA sees **"This midday draft changed. Reload it before sending."** No midday sent from the new UI can go while the send is built this way. |
| **EOD blocked behind it**, but only where the midday rule is on: `begin` refuses an EOD with no accepted midday when `middayRequired` (a `dailyEmailPolicy` row `midday`) is set. | `convex/lib/dailyEmail.ts:9` | If the policy is on in production, every EOD fails too. Whether it is on is a live fact (A1). |
| **REVISED EODs are sent as a second original.** The send leaves out `dailyParentId` and `previewConfirmed`, although the screen already has the "I reviewed it" tick and the original's id (`mail.revisedOf` = the backend id). | `DailyEmailView.tsx:562, 853`; `actions.ts:4749` | Refused: "The end-of-day email has already been sent today for this location." |
| **Effort-table edits are dropped.** No `effort_*` / `target_*` fields are posted; `effortFromForm` (`src/lib/eod.ts:191`) then keeps the computed numbers. The route already allows these prefixes (`src/lib/uiDailyEmail.ts`). | read | The email goes, with the TA's typed numbers lost. Not a send failure. |
| **Openings with work locations cannot send from the new UI.** No `workLocationId` anywhere in the new UI's email screen; `requireWorkLocation` refuses a located opening without one. | `convex/ta/dailyEmails.ts:145, 185` | Every email on those openings fails. Fixing it needs a location picker, which is new screen design (see 4). |
| Graph code (`graphMail.ts`, `graphClient.ts`, `eodMail.ts`) | read | Sound, unchanged since 20 Nov. Two weak spots: the sign-in request has **no time limit**, and its error drops the network cause. |
| The server move (Dec 2026, 213.136.65.161) | not checkable from the repo | Microsoft settings (`MS_TENANT_ID`, `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `MS_SENDER_EMAIL`) and Microsoft's view of the new IP live on the server. Can only be confirmed on live (A1). |

### 1.2 Scoops: the 2 + 2 cause is not proven yet

| Finding | Checked in | Verdict |
|---|---|---|
| The page adds each upload to the list; the list is replaced from the backend answer every time. | `ScoopsView.tsx:184-259` | Not the cause as read. |
| **Same-LinkedIn merge without a name check.** `findSameCandidate` joins a new CV to the first person holding the same LinkedIn profile, with no `namesAgree` and no "only one holder" rule, unlike email and phone just below. | `convex/lib/sameCandidate.ts:35-41` | **Real hole.** If a CV carries someone else's LinkedIn (an agency's, a recruiter's), the new CV lands on the earlier person's record and card. Best candidate for "2 + 2 shows 2". |
| A scoop that lands on a person already on the opening says nothing to the TA unless another TA owns them. | `convex/ta/scoopUpload.ts:139-145` | Real: the card changes silently. |
| The list reads only the opening's newest 400 applications and hides `unresponsive` ones. | `convex/ui/opening.ts:156-161` | Real limits. They hide **older** scoops on busy openings, not the first 2 of 4. Fix only if the reproduction shows it. |
| The same upload read twice by the 2-minute cron. | `convex/cvs/cvUploads.ts:597` | **Ruled out:** `inExtractionQueue` skips it. |
| *Sent by* menu shows made-up names and `fromUserId` is never sent. | `ScoopsView.tsx:88-93, 241` | Real, but not the reported problem. Separate item (4). |

### 1.3 Editing a scoop's details

| Finding | Checked in |
|---|---|
| **Shortlist already moves a scoop into the Pipeline** (one or several ticked). | `ScoopsView.tsx:205, 470-495` |
| The Scoops reading view shows the CV only (`CvPages`); the **Green box details** panel (designation, company, salaries, notice) exists only in the Pipeline's `CvPreview.tsx` (since `f80ebdfa`, today). It saves through `/api/ui/cv-box` → `saveReviewDetails`. | `CvPreview.tsx:145-165, 700-712`; `src/app/api/ui/cv-box/route.ts` |
| **Phone and email cannot be edited** in the new UI's Pipeline or Scoops. The old app already has a save for them with every rule (seat, collision lock, `opening.act`): `writeCandidateProfile` (`src/lib/candidates/profileWrites.ts`), used by `updateCandidateContact`. | read |
| **Age** shows in the box but is not saved: the candidate record has no age field. Keeping it needs a schema decision. | `CvPreview.tsx:700-702` |

---

## 2. Verdict on the Antigravity plan

Right on the main point, and it found what the first version of this plan missed: the
midday bug is in the code and certain. Corrections:

| Antigravity said | Correction |
|---|---|
| "100% deterministic bug that breaks every Midday and cascades to block EOD" | Midday: yes. EOD: only while the midday rule is on in production. A live check is still needed for that, and for Microsoft. |
| Fix midday by wiring `ui/email:addMidday` and keeping backend drafts in `fromLive` | More work than needed, and a retry after a failed send would need the new revision. The backend already has **reuse-or-create**: `ui/emailSend:middayDraft` (today's open or failed midday, else a new one, with its revision). Expose it, call it just before posting, send its id and revision. |
| Pass `workLocationId` "with a location switcher" | A switcher is new screen design; the new UI's rule is to build only the owner's designs. Listed for the owner (4); until then the screen should say plainly that located openings send from the old page. |
| H1 fix: name check on the LinkedIn match | Agreed. |
| Remove the 400-row limit and handle `unresponsive` | Real, but not shown to cause 2 + 2. Do it only if the reproduction or the live opening shows it. A proper fix needs an index (schema change). |
| Wire the real *Sent by* list | Real, separate from the report. Its own small change, not in this PR unless the owner wants it. |
| Phone/email: extend `uiCvBox` / `cv-box` / `reviewWrites` / `saveReviewDetails` | Reuse `writeCandidateProfile` instead: it already validates and checks the seat and the collision lock. One call per changed field from the cv-box route. |
| Persist age | No age field on the record. Owner decides whether to add one (schema change) or keep it on the box only. |
| "Phone explicitly requested by TAs" | Not in the request as it reached us. Owner to confirm phone and email (4). |
| Part D checks | Agreed: add `npx tsc --noEmit -p apps/new-ui` and `npm --prefix apps/new-ui run build`. |

---

## 3. The plan

Branch `hdbinath/dev`, one PR into `main`.

### Part A: emails

**A1. Live, read-only (owner go-ahead).**
- Is the midday rule on: the `dailyEmailPolicy` row `midday` and its `requiredFrom`.
- Recent `dailyEmails` rows: `submissionType`, `status`, `sendError`. Expect midday refusals
  that never reserved a row; any row that did reach Microsoft shows its reason in `sendError`.
- Backend log lines from `ta/eodMail:send` and `[Graph Client]`; app log `[api/ui/daily-email]`.
- Ask the desk for the exact sentence on screen. "This midday draft changed" confirms the
  midday bug.

**A2. Fix the midday send** (new UI + one small backend change).
- `convex/ui/emailSend.ts`: add a public mutation that returns `middayDraft`'s `{ id, revision }`
  for the signed-in person (same access check as the other `ui/*` mutations). Register it
  in `apps/new-ui/src/lib/backend.tsx` `door`.
- `DailyEmailView.tsx` `send()`: for a midday, call it first, then post `dailyDraftId` and
  `dailyDraftRevision`. A retry after a failed send reuses the same draft.
- Test: a midday sent twice after a failure uses one draft row (`tests/dailyEmails.test.ts`).

**A3. Fix REVISED EODs and the effort table** (new UI only).
- When `mail.revisedOf` is set: post `dailyParentId` (the original's id) and
  `previewConfirmed: "on"` (the screen's own tick already guards the button).
- Post the effort row as `effort_*` / `target_*` fields, the names `effortFromForm` reads.
- Test in `tests/uidailyemail.test.ts` for the form fields the new UI builds.

**A4. Harden the Microsoft sign-in** (`convex/lib/graphClient.ts`).
- 30 s time limit on the token request, so a hung sign-in fails at once ("nothing was
  sent") instead of sitting in "sending" for 15 minutes.
- Put the network cause in the error (the `why(e)` pattern from `graphMail.ts`).
- Test in `tests/graphmail.test.ts`.

**A5. If A1 shows a server cause, fix it there.**

| Cause | Fix | Who |
|---|---|---|
| Microsoft settings missing on the new backend | Set them | Release pipeline or an owner on the server, never from a laptop |
| Microsoft refuses 213.136.65.161 | Allow the IP in Entra Conditional Access | Microsoft 365 admin |
| Server cannot reach Microsoft | Fix DNS or outbound network | Owner on the server |

**A6. Clear what got stuck.** Uncertain sends settle through the 5-minute
`ta-check-uncertain-sends` job or a Lead's Reconcile. Never resend them automatically.
Failed middays are sent again by the TA. Repairing whole days, if needed, is a `dryRun`
migration run by the pipeline.

### Part B: Scoops

**B1. Find the cause.**
- Live, read-only (owner go-ahead): one opening where 2 + 2 showed 2. For its 4
  `cvUploads` rows: `fileHash`, `candidateId`, `routeNote`, and whether two uploads point
  at one candidate.
- Local (`deploy/local/start-app.sh`): 2 + 2 different CVs; then a pair sharing a LinkedIn
  URL with different names; then the same file twice.

**B2. Fix it.**
- `convex/lib/sameCandidate.ts`: a LinkedIn match counts only when one person holds it
  **and** the names agree (the email and phone rule). Tests in `tests/samecandidate.test.ts`:
  shared LinkedIn with different names gives two people; same LinkedIn with the same name
  still merges.
- `convex/ta/scoopUpload.ts` `fileScoop`: when the scoop lands on a person who was already
  on the opening, set `routeNote` "Already on this opening as <name>." so the upload card
  says it instead of a card silently changing.
- Only if B1 shows it: the 400-row window and `unresponsive` re-uploads in
  `convex/ui/opening.ts`.
- Only if B1 finds wrongly joined people on live: a repair migration with `dryRun`,
  owner-reviewed, run by the pipeline.

### Part C: edit a scoop, then move it

**C1. Details in the Scoops reading view.** Reuse the Green box details panel from
`CvPreview.tsx`: move `DetailFields` and its load/save into a shared component, and render
it under the CV in `ScoopsView.tsx`. It saves through the existing `/api/ui/cv-box`.

**C2. Phone and email (once the owner confirms).**
- `src/app/api/ui/cv-box/route.ts`: accept `phone` and `email`; for each changed one call
  `writeCandidateProfile`, which keeps its own checks.
- Add Phone and Email fields to the panel, in both Pipeline and Scoops. They update the
  candidate only and never print on the Prepared CV's green box.
- Check that `repo.updateCandidateContact` refreshes `phoneClean` (the phone match and
  WhatsApp depend on it).

**C3. Into the Pipeline.** Shortlist stays as it is, for one scoop or several. Check that a
scoop edited before Shortlist keeps its edits after the move.

### Part D: checks and release

1. `npm test`, `npx tsc --noEmit -p .`, `npx tsc --noEmit -p convex`,
   `npx tsc --noEmit -p apps/new-ui`, `npm --prefix apps/new-ui run build`.
2. Local, end to end:
   - Midday 1 (with and without CVs) and a retry after a failure.
   - EOD, a REVISED EOD, and typed effort numbers reaching the email.
   - 2 + 2 scoops showing 4.
   - Edit details and phone in Scoops and Pipeline: saved, shown after reload, not on the
     green box.
   - Shortlist 2 of 4.
3. New UI screens at 1920×950, 1267×587 and 375×812.
4. Update and stamp the skills whose files change: `eod-email`, `email-intake`
   (`graphClient.ts`), `scoop`, `cv-extraction` (`sameCandidate.ts`), `openings` if listed.
   `node .claude/skills/skill-sync/staleness.mjs check` passes.
5. One PR into `main`. The PR names what TAs will see change; nothing changes in what the
   Director receives. Owner releases (`git push origin main:production`).

---

## 4. Owner decisions and go-aheads

| Item | Why |
|---|---|
| A1 and B1 live reads | Touch the live server (read only) |
| A5 server or Microsoft changes, A6/B2 repair migrations | Live changes, through the pipeline |
| **Phone and email editable?** (C2) | Not in the request as it reached us |
| **Keep age?** Box only, or a new candidate field (schema change) | Scope |
| **Work-location openings in the new UI:** design for a location picker, or send those from the old page | New screen design is the owner's |
| *Sent by* list on Scoops: in this PR or separate | Separate from the report |
| Release | Live deploy |

## 5. Risks

- Tightening the LinkedIn match affects every CV upload, not only scoops. People who really
  are the same and whose names are written differently will now get two records; `namesAgree`
  already decides this for email and phone, so the behaviour matches theirs.
- If A1 shows a Microsoft or server fault as well, A2–A4 alone will not make emails go.
- Uncertain sends are never resent automatically (EOD invariant 2).
