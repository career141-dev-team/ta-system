# The Ops System integration API

The Ops System is the client side of Career 141: enquiry, agreement,
requirement, the client's CV sets, interviews, placement, invoice, the 90-day
guarantee and the close. It is a **separate service with its own backend and
its own database**. It never touches this one. The only connection is this
API and, later, an events feed.

The rule that shapes all of it: **the TA System must keep working exactly as it
does**. Everything here is read-only, so nothing in this pull request can
change what a TA sees. The writes and the events feed come later, each on its
own.

## Credentials

The backend must have `OPS_API_TOKEN` set before these routes answer anything.
It is **a different secret from `CAPACITY_PLANNER_READ_TOKEN`**, on purpose: one
integration's key must never unlock the other's data, and either can be rotated
without touching the other. Without it the routes fail closed with HTTP 503.

At least 32 random bytes (43 base64url characters or more). An authorised
operator can generate one:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Set it through the release pipeline, never from a laptop, and give the same
value to the Ops System's own environment as `OPS_TA_TOKEN`.

## Endpoints

Base URL: the TA Convex HTTP endpoint (production: `https://api.career141.com`).
`Authorization: Bearer <OPS_API_TOKEN>` on every request.

| Method and path | Query | Answers |
|---|---|---|
| `GET /integrations/v1/people` | `active=true` | every user: `id, fullName, email, taRole, isActive` |
| `GET /integrations/v1/clients` | `q=` or `nameKey=` | `id, name, nameKey, industry, esaSignedAt, status, opsOwnerId, contacts[]` |
| `GET /integrations/v1/openings` | `clientId=`, `status=` | `id, title, clientId, status, primaryRecruiterId, taLeadId, headcount, assignedAt` |
| `GET /integrations/v1/openings/{id}` | — | the same shape, one opening |
| `GET /integrations/v1/openings/{id}/pipeline` | `stage=` | `applications[]` (`id, candidateName, currentStage, setNumber, backupForApplicationId`) and `counts` per stage |
| `GET /integrations/v1/openings/{id}/shortlist` | — | the Director's shortlist (stage `director_shortlist` only): `{ openingId, title, applications[] }`, each (read from the application's copy, else the candidate record, as the board does) `id, candidateId, candidateName, candidateEmail, candidatePhone, candidateTitle, candidateExperience, currentSalary, expectedSalary, noticePeriodDays, noticePeriodText, shortlistedAt, hasCv, cvPath`. How an Ops position linked by this opening's id (copied from the ⋮ beside the Pipeline tab) shows its people (17 Dec) |
| `GET /integrations/v1/openings/{id}/client-sets` · `/client-sets/{n}` | — | the client rounds: `setNumber, applicationIds, applications[] (id, name, preparedCv), dispatch, status, sentAt, receivedAt`. By number it answers one set, not a list of one |
| `GET /integrations/v1/placements?openingId=` · `/placements/{id}` | — | `placedSalary, currency, salaryBasis, package, offerLetterFileId, joinDateMs, joinConfirmedAt, fellThroughAt/Reason` |
| `GET /integrations/v1/applications/{id}/prepared-cv` | — | the file itself, streamed, `no-store`. Ops fetches it once and keeps its own copy |
| `GET /integrations/v1/applications/{id}/cv` | `inline=1` | the same file under the name `cvPath` hands out; `inline=1` opens it in a browser instead of saving it. TA's R2 keys never leave TA: Ops fetches the bytes with its own key, from its own server |
| `GET /integrations/v1/events?after=&limit=` | — | `{ events: [{id, type, at, data}], cursor }` — see **The events** below |

**The body is the payload itself**, not an `{ok, data}` envelope: the Ops
client reads `response.json()` as the value and uses the status code for
failures. Errors keep this repository's existing shape, `{ "error": "..." }`
with a 4xx or 5xx status. The field names are the Ops client's own
(`ops-system/src/lib/ta.ts`), so they are the contract - do not tidy them to
match ours.

At most 100 rows per read. There is no cursor yet: nothing the Ops System
reads today is near that, and a paging scheme nobody uses is a paging scheme
nobody tests.

## Two honest gaps

- **`opsOwnerId` is always null.** Who owns a client on the Ops side is the Ops
  System's own record; we hold nothing to answer with, and inventing one would
  be worse than saying nothing.
- **A contact's role.** Our contacts carry a free-text `title` and an
  `isPrimary` flag. A client set goes to whoever Ops reads as `"hr"`, so the
  primary contact is mapped to `hr` and everyone else keeps their title. If the
  desk starts recording a real role, map it in `toOpsClient` instead.

An opening with no normalised `clientId` (a job made before the clients table
existed) is returned with an empty `clientId` rather than hidden. A position
Ops cannot match is a question for a person, not a silent gap.

## The writes

Off by default. Three things have to be true before a write does anything:

1. `OPS_API_TOKEN` is set (the same key as the reads).
2. `OPS_API_WRITES_ENABLED` says `on`. Anything else - including unset - and
   every write answers 503 saying so, and the Ops System keeps it in its own
   outbox. This is how the reads can go live weeks before the writes do.
3. `OPS_API_ACTOR_EMAIL` names an **active TA user**. Every Ops-originated
   change is recorded as that person. Unset or unknown, the writes refuse: an
   unattributable change to a live opening is worse than no change.

| Method and path | Body | What TA does |
|---|---|---|
| `POST /integrations/v1/notify` | `userId, type, title, body, jobId?` | a bell of type `from_ops`, with what Ops called it at the front of the body |
| `POST /integrations/v1/openings` | `clientId, title, country?, brief?, assignedTaIds?, requestedTaLeadId?, priorityTier?` | `ta/openings:create` - the opening, its first post and its brief, exactly as the app makes them |
| `POST /integrations/v1/openings/{id}/status` | `status` (`open · on_hold · filled · closed`), `reason` | `ta/openings:updateMasterSheet`, which refuses a change with no reason |
| `POST /integrations/v1/openings/{id}/working-stage` | `mode` (`100% · Follow-up · Add-on`), `userId?` | `ta/openings:setWorkingStage`, the same mutation the lead's own menu uses |
| `POST /integrations/v1/openings/{id}/team` | `primaryRecruiterId?`, `hundredPercentDay?` | puts that TA on 100% for the opening and tells them. **It does not change who the primary recruiter is** — see the gap below |
| `POST /integrations/v1/openings/{id}/ad-channel` · `/posts` | `channel, state?, url?, applyAlias?, liveAt?, closedAt?, cost?` | the advert's own `jobPosts` row, so a CV sent to its alias arrives with its source already known |
| `POST /integrations/v1/clients/{id}` | `opsOwnerEmail, opsOwnerName` | records who looks after them on the Ops side, which TA had nowhere to put |
| `POST /integrations/v1/client-sets/{roundId}/sent` | `sentAt, receivedAt?, sentTo[]` | the round is sent, and **the day the client received it** — every Ops clock counts from that, not from the send |
| `POST /integrations/v1/applications/{id}/client-decision` | `decision` (`shortlisted · rejected · hold`), `reason`, `reviewedByName?` | TA's own state machine moves the candidate, and the client's words go on a `clientReviews` row. A rejection with no reason is refused |
| `POST /integrations/v1/applications/{id}/client-owned` | `claimedAt, because?` | the claim is recorded and the candidate comes out of the set, through the same state machine |
| `POST /integrations/v1/applications/{id}/reference-request` (also `POST /reference-requests`) | `applicationId` | a bell to the TA: ring the referee, write down what was said. No form, no score |
| `POST /integrations/v1/interviews` | `applicationId, scheduledAt, round?, interviewFormat?, interviewers[], whereOrLink?` | the interview row, and the application points at it |
| `POST /integrations/v1/interviews/{id}/attendance` · `/cancel` · `/client-decision` | `outcome · decision · reason` | the outcome on TA's own row |
| `POST /integrations/v1/placements/{id}/join-date` · `/no-show` · `/cancel` · `/left` · `/invoice-state` | `joinDateMs · reason · invoiceNumber, amount` | keeps TA's placement row true, which is what its closing checklist reads |

**Every write carries an `idempotencyKey`** of 8 to 200 characters. Ops queues
its writes and retries after an outage, so the same one will arrive twice: the
answer we gave the first time is kept in `opsApiWrites` and handed back with
`"repeated": true`, and nothing happens again. A retried hand-over cannot make
two openings.

**They go through TA's own mutations, never around them**, so TA's rules, its
audit and its bells happen exactly as they do when a person clicks. A refusal
from TA comes back as **422** with TA's own sentence, which the Ops side shows
to whoever pressed the button.

## The events

TA tells Ops what happened by writing a row in the **same transaction as its
own change** and carrying on. Ops reads `GET /events?after=<cursor>` every
minute and hands back the `at` of the last event it handled.

**TA never waits for Ops.** `raiseOpsEvent` is wrapped and never throws: a
failure is logged and the TA write goes through. A bell the Ops System never
hears is bad; a Place that fails because telling Ops failed is far worse, and
that is the only way this could hurt anybody. It is written down in
`convex/lib/opsEvents.ts` so nobody "fixes" it into throwing.

An empty batch hands back the cursor it was given, so a quiet hour cannot
wind the reader backwards and make Ops replay a day.

### Every one of the twenty-five, and who raises it

Counted on both sides on 6 November, because the two had drifted badly: Ops
knew how to handle 25 types, this repository declared 15 and raised 5 — and
four of those five were raised inside `opsWrite.ts`, so they only fired when
**Ops itself** had just called us. They told Ops what Ops already knew.

The worst of it was `client_set.ready`, never raised at all. It is the trigger
for the whole Ops client-side flow: a set of CVs ready here, and every clock
Ops runs counts from the day the client received it. Nothing raised it, so
none of those clocks ever started.

**Raised by TA's own work — 16.** These are the ones Ops has no other way to
learn.

| Event | Where |
|---|---|
| `application.stage_changed` | every stage move, beside TA's own `pipelineEvents` row |
| `offer.made` | a candidate reaches `offer` |
| `offer.accepted` | `offer` → `placed` |
| `offer.declined` | `offer` → `rejected` or `unresponsive`. Both mean the offer did not hold; the stage travels in the event for anyone who needs to tell them apart |
| `placement.created` | a candidate reaches `placed` |
| `placement.fell_through` | a candidate leaves `placed` |
| `client_set.ready` | a **client** review round created in `mailIntake/aiReader.ts` |
| `director_round.sent` | the **director** form of the same round, and the accepted end-of-day email in `lib/dailyEmail.ts`. A revision is not a new round |
| `director_round.decided` | a director round answered, in `mailIntake/decisions.ts`, carrying the decisions themselves |
| `opening.created` · `updated` · `closed` | through this API |
| `opening.jd_approved` | the JD approved, in `ta/commit.ts` |
| `opening.working_stage_changed` | `setWorkingStage` — the TA lead's own menu lands there, and so does this API |
| `interview.booked` · `interview.outcome` | through this API |

**The offer and the placement come off the stage on purpose.** The
`placements` and `offers` tables are never written anywhere in this repository
outside this API, so there is no Place row to hang an event on. The stage *is*
the event, and all five are raised in one file beside branches that already
test the same two stages.

**Written by Ops itself — 7.** Declared so Ops can name them, deliberately
never raised here. Each is something Ops records through this API, so TA
raising it would be TA telling Ops what Ops just told TA.

`placement.joined` · `placement.no_show` · `interview.confirmed` ·
`interview.candidate_out` · `interview.feedback` · `jobpost.live` ·
`jobpost.closed`

Two of those are worth spelling out, because they look like gaps and are not:
the **`interviews` table is written only by this API** — nothing in TA creates
or updates an interview, so there is no TA-side interview feedback to raise —
and **`jobPosts.status` changes only through `/openings/{id}/posts`**. TA
creates the first post with the opening; every state after that is Ops telling
us.

**Waiting on a feature that does not exist here — 2.** Not missing wiring.
The thing that would raise them has not been built.

| Event | Why not |
|---|---|
| `reference.reported` | this API rings a bell asking a TA to call the referee, and there is **no row anywhere** for what the referee said. Nothing to raise until there is somewhere to write it down |
| `candidate.rejection_notice_sent` | `rejectionLoopEvents` is declared in the schema and **never written**, here or anywhere |

Both stay declared, so Ops can name what it is waiting for and whoever builds
the feature finds the event already named.

`tests/opsEvents.test.ts` holds all three lists and prints the count, so the
numbers cannot drift without somebody seeing it.

## The one deliberate gap in the writes

**Who the primary recruiter is stays a TA action.** TA's own mutation for it
asks for a signed-in admin or TA manager, and a server-to-server call has
nobody to be. So `POST /openings/{id}/team` records what the requirement
meeting decided — that TA on 100% for that opening, through the same mutation
the lead's own menu uses — and tells them, with the 100% day in the bell.
Changing the assignment itself is left to a person in TA on purpose.

## What is not here yet

The Director's round events (`director_round.sent` / `decided`), the offer
events, and `placement.created` / `joined` / `no_show` — those are raised
where TA's own Place and offer paths write, and each one is a change to a
live code path, so they come with the pilot rather than before it. Ops
already learns about a placement the same day through `application.stage_changed`
reaching `placed`.
