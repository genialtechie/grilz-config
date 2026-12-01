# Linear board sweep — Nov 30, 2026 (Magpollo, team MAG, project "Jeweler Go-To-Market")

**Status: REPORT-ONLY. No board writes were made in this sweep.**
Haleem is running through the open tickets live with Jr starting Dec 1, so nothing was moved, closed, or commented on Linear. Everything below is verified state + recommendations, ready to apply during that live review. Close-candidates are flagged, not closed.

**Scope:** full board, 235 issues (re-pulled with limit 250, hasNextPage false).
Done 102 · Backlog 86 · In Progress 27 · Todo 16 · Duplicate 2 · Canceled 2. Open: 129.

**Method:** every ticket read live (issue + comments). Build tickets checked against git (branches/PRs) and workspace notes. Lead tickets checked against the live Magpollo Engine + outreach tracker. Three verifiers ran in parallel (build/redesign, jeweler leads, older/other); all recommendations below were verified by them and spot-checked by the coordinator. Nothing was changed anywhere — Linear, Engine, or code.

**Rules applied:**
- Verify before moving anything. Never guess, never work from memory notes alone.
- Close bar (Oyudo reads this board and likes closing tickets himself): close only when verifiably complete AND no human verification is left. Anything code-done but needing a human test stays OPEN with a short note naming the test — Oyudo or Haleem closes it after verifying.
- Anything Haleem says he'll test himself stays open for him (MAG-229: he tests Dec 1).
- Comments on the board stay ADHD-friendly: short lines, plain words, max ~6 lines. Long form lives here + in the repo copy + as a collapsed "Agent context" section on each changed ticket's description. Never paste long form into a board comment.
- Svmba (MAG-165) never touched. MAG-203 (holiday promo, work in progress) and MAG-235 (news-jump ideas, just created) not touched.

**Where this file lives:**
- Master copy (Jr's workspace): `~/workspace/redesign-sync/board-sweep-20261130.md`
- Shared copy (any agent can pull it): `docs/board-sweep-20261130.md` on the `redesign` branch of grilz-config
- Per-ticket long form: collapsed "Agent context" section appended to each changed ticket's description (to be added when the change is applied during the live review)

---

## Counts

| Action | Count |
|---|---|
| Recommended moves (Backlog/Todo → In Progress) | 20 |
| Close-candidates (verified complete, NOT closed — for live review) | 2 |
| Flagged (needs a decision, left as-is) | 11 |
| Leave + short comment drafted (no status change) | 11 |
| Left alone, no comment | ~150 |
| Done spot-checked (older set) | 83, none stale |
| New ticket to create | 1 (Lawrence Turner) |

**Recommended moves (20):** MAG-230, MAG-234, MAG-136, MAG-202, MAG-149, MAG-150, MAG-151, MAG-152, MAG-153, MAG-154, MAG-159, MAG-168, MAG-184, MAG-185, MAG-189, MAG-192, MAG-194, MAG-195, MAG-199, MAG-200.
**Close-candidates (2):** MAG-231, MAG-129.
**Flagged (11):** MAG-201, MAG-222, MAG-223, MAG-224, MAG-225 (one shared flag), MAG-130, MAG-174, MAG-105, MAG-57, MAG-135, MAG-104, MAG-103, MAG-109 — plus MAG-233 (CI billing check, no comment drafted yet) and the Lawrence Turner / Tyler Irving items in §5.

---

## 1. Verify-only — confirmed correct, no change

- **MAG-228 Done** — main merged into redesign Nov 30, 7 conflicts fixed, 603 tests pass. Human end-to-end test lives on MAG-210, not this ticket. Stays Done.
- **MAG-229 In Progress** — reopened Dec 1 04:47 UTC with Haleem's "testing tomorrow (Dec 1)" note. Screens built, live checks open. **Do not close — Haleem tests it Dec 1.**
- **MAG-232 Done** — Haleem decided Nov 30: named extras stay their own section, never folded into charms. Decision ticket, complete. Stays Done.
- **MAG-206/207/208/209/210/211/212 In Progress** — all code-done or mostly, all with a live human test or decision still open (describe live test; one-code SMS + Firebase billing; own-site prices unverifiable; full after-Done run; human test of all flows + live F1/N3 walks; offer decision 30d/$149 vs 14d/$199; MAG-212 migration unapplied + flip never seen live). None closeable.
- **MAG-147 In Progress** — umbrella; rollout not done, sub-tickets open. Stays.
- **MAG-222/223/224/225 In Progress** — PRs #61–64 all OPEN, mergeable, unmerged, base `main`. Verified the fixes are NOT in redesign at 2d4a29c. See flag in §4.
- **MAG-132 Emerald In Progress** — shop live, trial to Dec 11; domain fix yes, opal prices still needed. Stays.
- **MAG-131 Mr Frost In Progress** — shop live, trial to Dec 11; tutorial + bio link + Stripe open. Stays. Watch item: Nov 25 shop outage ("will be back soon", API `status: "paused"`) has no resolution comment on the ticket — most likely his 14-day trial running out; trial extension to Dec 11 would resolve it, but nothing confirms the shop is live again.
- **MAG-133 MykeJr In Progress** — Engine Qualified, follow-up sent Nov 23, waiting on reply. Stays.
- **MAG-127 Ceddy In Progress** — Engine Proposed, Argie ghosted; next move is in-person visit. Stays.
- **MAG-128 Designs by Chris In Progress** — Engine Contacted, Chris not in on Nov 11 revisit; time next visit to when he's in. Stays.
- **MAG-114 Distribution sprint In Progress** — extended to Dec 4, still live. Stays.
- **MAG-56 Outreach playbook In Progress** — framework rewritten Nov 23, current. Stays.
- **MAG-79 In-person demo run In Progress** — started Nov 23; Oct 22–23 Argie/Ceddy calls logged. Stays.

---

## 2. Close-candidates — verified complete, NOT closed (for the live review)

### MAG-231 — Describe it offers extras, PVD coat, diamond grades where the shop sells them (Backlog → Done)
**Evidence (verified in code):** `server/describeSpec.ts` learned extras/grades/PVD in the Nov 30 sync (commit 777e123). `server/__tests__/describe.test.ts` has the block "describe-it learns extras, grades and PVD (MAG-210)" covering each one plus the pairing rules: only lists the extras, grades and PVD colours the shop sells; puts named decorations on plain teeth; drops decorations on iced teeth; puts a diamond grade on iced teeth, only the tiers for the stone; puts a PVD coat on plain teeth only; keeps extras, grades and PVD when the set changes size. Suite 603 pass at 2d4a29c. The ticket's done-when is exactly this test coverage.
**Why it meets the close bar:** nothing in this ticket's scope needs a human test. The live describe-it check (real phone, text + photo on the preview) belongs to MAG-206 and stays open there. Closing this ticket does not claim describe-it works live.
**Draft comment (short):**
> Close-candidate — describe-it now knows extras, grades, PVD
> - describe.test.ts covers each one + pairing rules (plain-only extras/PVD, grades match stone)
> - Suite 603 pass at 2d4a29c, no live test needed for this ticket
> - Live describe test stays on MAG-206
> - Full detail: docs/board-sweep-20261130.md + Agent context below
**Agent context:**
>>> Agent context (board sweep Nov 30, 2026)
What was checked: live Linear issue + comments (0 comments); `server/describeSpec.ts` and `server/__tests__/describe.test.ts` on branch `redesign-sync-mag210` at `2d4a29c`; `~/workspace/redesign-sync/WORK-NOTES.md` (Phase 2 build + Opus review).
Evidence: the Nov 30 sync built this — schema, instructions, `describeCurrent`, `stripIndex`, `planToSpec`, `fitTooth` all learned extras/grades/PVD, with pairing rules (extras plain teeth only, grades iced only and matched to the stone, PVD plain only; moissanite drops grade with a note). Tests added (7 new describe tests in the +16): only the shop's extras/grades/PVD colours are listed; decorations land on plain teeth in catalog order; decorations on iced teeth are dropped with a note; grades only the tiers for the chosen stone; PVD on plain teeth only; all three survive a size change. Full suite 603 passed / 0 failed at 2d4a29c; Opus failure-mode review passed describe-it (clamps probed, no live AI called).
Why close-candidate: the ticket's done-when is "`server/__tests__/describe.test.ts` covers each one" — that is verifiably met in code, and nothing in this ticket's scope needs a human test.
Scope note (not a blocker): the live describe-it check (real phone, text + photo on the preview) is still open — but it belongs to MAG-206, which stays In Progress. Closing this ticket does not claim describe-it works live.
>>>

### MAG-129 — Karolina Kustoms (In Progress → Done, Lost)
**Evidence (verified in both systems):** Engine prospect `30a050f8` stage **Lost**, next step: "Parked Nov 12 - gone quiet on TikTok, prices not on her page so no pre-build path. No further follow-up." Linear comments agree: Nov 12 (Haleem) — "Parked Nov 12 per Haleem. She has gone quiet on TikTok (his follow-up was seen, no reply), and her prices are not on her page, so there is no way to pre-build her shop. No further follow-up." Arc: TikTok DM "Build" Nov 9; pitch sent; she asked "How much is it"; Haleem said free 30 days then $149/mo; she replied "Ok, I'll send you all my price in like hr" — never sent the prices. Follow-up seen, no reply. Haleem himself parked it Nov 12.
**Why it meets the close bar:** Lost with evidence in BOTH systems, decided by Haleem himself, no human test pending, no follow-up left. Do not re-contact. If she ever resurfaces, reopen from the Engine record.
**Draft comment (short):**
> Closing as Lost. Details in Agent context below + docs/board-sweep-20261130.md
> - Parked Nov 12, gone quiet on TikTok
> - Never sent prices, no pre-build path
> - Haleem parked it — no follow-up left
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 3 comments, live Engine prospect 30a050f8-623d-4ce6-9f57-16deaf262143, outreach tracker.
Engine: Lost, updated Nov 12. Next step: "Parked Nov 12 - gone quiet on TikTok, prices not on her page so no pre-build path. No further follow-up."
Linear: was In Progress. Comments agree with the Engine: Nov 12 (Haleem) — "Parked Nov 12 per Haleem. She has gone quiet on TikTok (his follow-up was seen, no reply), and her prices are not on her page, so there is no way to pre-build her shop. No further follow-up." Nov 12 earlier: "looks like they are ignoring the TikTok thread right now. Deprioritize; one last follow-up later, otherwise park it."
Evidence: the full arc is closed. TikTok DM "Build" Nov 9; pitch sent; she asked "How much is it"; Haleem said free 30 days then $149/mo; she replied "Ok, I'll send you all my price in like hr" — and never sent the prices. Follow-up seen, no reply. Haleem himself parked it Nov 12.
Why close: Lost with evidence in BOTH systems, decided by Haleem himself, no human test pending, no follow-up left to do. This is the only lead ticket in the sweep that meets the close bar (Won or Lost with evidence).
Still open: nothing — do not re-contact. If she ever resurfaces, reopen from the Engine record.
>>>

---

## 3. Recommended moves — build / redesign set

### MAG-230 — Price-parity test (Backlog → In Progress)
**Evidence:** parity test `src/components/creator/__tests__/builderParity.test.ts` exists on the merged branch (17 cases; Luckey $1,300/$1,850/$1,460 identical on both builders; demo grades + PVD covered); v2 dev-server parity report 9/9 scoped pass. Not Done: ticket requires the test to run in CI (CI still fails in ~4s, MAG-233) and live-site F1/N3 walks are still open, L3 inputs unpinned.
**Draft comment (short):**
> Moving to In Progress — parity test now exists
> - 14+ case test in builderParity.test.ts, Luckey $1,300 / $1,850 / $1,460 match on both builders
> - v2 dev-server parity 9/9 scoped, suite 603 pass
> - Still open: CI gate, live-site F1/N3 walks, L3 inputs unpinned
> - Full detail: docs/board-sweep-20261130.md + Agent context below
**Agent context:**
>>> Agent context (board sweep Nov 30, 2026)
What was checked: live Linear issue + comments (0 comments, no prior board note); `src/components/creator/__tests__/builderParity.test.ts` on branch `redesign-sync-mag210` at `2d4a29c` (merged to origin/redesign Nov 30); `~/workspace/redesign-sync/full-test/parity/PARITY-REPORT-V2.md` (Tester C follow-up, Opus-reviewed).
Evidence: the parity test exists and passes as part of the 603-pass suite — 17 cases including Luckey 12-teeth yellow 10K $1,300, 14K $1,850, 6-teeth white 14K open-face $1,460 identical on both builders, plus demo grades, PVD round-trip, charms, fangs, letters, below-base, seeded roll, volume hint. The v2 dev-server parity run (Dec 1 ~02:35–03:35 UTC, tip 129ef1c) reports 9/9 v2 totals matching the live-config arithmetic, with L1 and N1 also observed on the live site.
Why the move: work on this ticket verifiably started after Nov 26, when it was just a plan in the description. It is no longer untouched Backlog work.
Why not Done: the ticket's done-when needs the test passing on merged redesign for every live shop AND running in CI. CI still fails in ~4 seconds on every run (verified `gh run list`, latest Nov 30 PR #65 run failed in 4s — MAG-233). The parity claim is scoped: 7 of 9 v2 cases were checked against config arithmetic, not a live-site v1 run; F1 ($1,550, default-contingent on Frost fitting) and N3 ($456, shared-engine rounding) were cross-checked only on the dev server, not the live site; L3's inputs are unpinned (its record has no intercepted array). "Parity green" must not be read as "prices are right."
Still open: (1) live-browser F1 + N3 walks on vvslab.magpollo.com; (2) pin L3 inputs; (3) CI green on redesign (MAG-233); (4) Frost mosaic $1,950/tooth still unconfirmed with Frost.
>>>

### MAG-234 — Go-live setup: Firebase billing, preview redeploy, security check, LAUNCH.md fixes (Backlog → In Progress)
**Evidence:** Firebase `vvs-lab` set up Nov 26 (phone sign-in on, US-only SMS, 4 authorized domains, web app registered); Vercel vars set for Production + Preview; migration `20261117000001_phone_and_describe` applied; preview redeployed Nov 30 (2d4a29c, Vercel success 19:41 UTC). Not Done: Firebase billing card (owner, 10 texts/day cap until added), `supabase/tests/isolation.sql` never run, LAUNCH.md fixes not applied (still lists `FIREBASE_SERVICE_ACCOUNT` as needed at line 44), own-site prices not done.
**Draft comment (short):**
> Moving to In Progress — go-live setup is half done
> - Done Nov 26: Firebase vvs-lab, Vercel vars, migration applied
> - Done Nov 30: preview redeployed (2d4a29c), content check SSO-blocked
> - Still open: Firebase billing card, isolation.sql, LAUNCH.md fixes, own-site prices
> - Full detail: docs/board-sweep-20261130.md + Agent context below
**Agent context:**
>>> Agent context (board sweep Nov 30, 2026)
What was checked: live Linear issue + comments (0 comments); ticket description's own "Done Nov 26" section; `docs/redesign/build/LAUNCH.md` on the sync branch; push/preview notes in `~/workspace/redesign-sync/WORK-NOTES.md`.
Evidence: setup work is real and dated Nov 26 — Firebase project `vvs-lab` (phone sign-in on, SMS US-only, authorized domains vvslab.magpollo.com, new.vvslab.magpollo.com, slumgoddessgrillz.com, build.genialtechie.site), Vercel env vars (`FIREBASE_PROJECT_ID`, `VITE_FIREBASE_*`, `PHONE_HASH_SECRET`) for Production and Preview, migration `20261117000001_phone_and_describe` applied to production. Preview redeploy happened Nov 30 with the redesign push (Vercel deployment success 19:41 UTC) — but every curl of new.vvslab.magpollo.com 302s to Vercel SSO, so served-bundle content was never verified.
Why the move: most of this ticket's setup is done; it is actively being worked, not untouched Backlog.
Why not Done: (1) Firebase billing is an owner action (card) — until added, SMS is capped at 10 texts/day; (2) `supabase/tests/isolation.sql` was never run (first attempt waited on an approval that wasn't given); (3) LAUNCH.md fixes not applied — it still tells the reader `FIREBASE_SERVICE_ACCOUNT` is needed, but `server/phoneAuth.ts` checks tokens with `FIREBASE_PROJECT_ID` alone and the org policy blocks service-account keys; `FIREBASE_PROJECT_ID` still missing from the variable list; new custom domains must be added to Firebase authorized domains; (4) own-site prices in `src/lib/tenant/vvslab.ts` still say sample prices (also MAG-208's open item — needs Supabase access to confirm whether the Nov 26 copy-the-top-shop-prices action happened).
Still open: billing card (Haleem), isolation.sql run, LAUNCH.md corrections, own-site prices, SSO-logged-in preview content check.
>>>

### MAG-136 — Growth partner program: agree plan, run 3-partner pilot (Todo → Backlog)
**Evidence:** pilot blocked on MAG-139 terms (1 item open) + MAG-142 list (not built) + zero partners; focus is jewelers-first (reaffirmed Nov 30).
**Draft comment (short):**
> Sweep Nov 30:
> - Pilot can't start yet
> - Needs MAG-139 terms (1 item still open) + MAG-142 list (not built)
> - Focus right now is jewelers first
> - Moved to Backlog until those land
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue, 0 comments, untouched since Nov 12. Pilot is 3 partners for 60 days; commission window is 6 months from the client's first payment (locked in MAG-139).
The "Decide" checklist is still unchecked: 13% base from the Acquisition Pool, VVS Lab recurring rule, content/event pay, booking links + fit checklist + first workshop, who manages partners, contractor agreement, first 3 candidates + start date, Operating Policy section in Notion.
Prerequisites all still open: MAG-139 (UK currency/fees open), MAG-142 (candidate list not built), MAG-146 (partners still TBD). Growth-partner work is paused while focus is jewelers-first (reaffirmed Nov 30).
Move Todo → Backlog, not cancel — revive when terms lock and the list exists.
>>>

---

## 4. Flags — build / redesign set (left as-is, needs a decision)

### MAG-201 — Builder upgrades from Trax teardown (Backlog, FLAG — one split item homeless)
**Evidence:** split Nov 25 per Haleem into MAG-213/214/215/216/217/218/219 + extras into MAG-204; all shipped/merged except 217 (gallery) and 218 (mirror/draw), which are their own open tickets. But the Nov 24 addition — "GEMS / INLAY library breadth is its own item" (Trax runs emeralds, rubies, blue diamonds, colored stones as inlay/gem options) — never got its own ticket. This index can't close until that item has a home or is confirmed covered elsewhere.
**Draft comment (short):**
> Flag — split is done, one item has no ticket
> - Randomize, PVD, grades, volume hint, cheaper style all shipped as own tickets
> - Left homeless: GEMS / INLAY library breadth (Nov 24 add)
> - Needs: spin it out as its own ticket, or confirm it's covered elsewhere
> - Full detail: docs/board-sweep-20261130.md + Agent context below
**Agent context:**
>>> Agent context (board sweep Nov 30, 2026)
What was checked: live Linear issue + 6 comments (Nov 23–25 split history, Trax preview test, Haleem's "offer EVERYTHING Trax offers" decision).
Evidence: the Nov 25 split is complete — MAG-213 randomize (PR #55 merged), MAG-214 PVD (PR #57 merged), MAG-215 grades (PR #58 merged), MAG-216 volume hint (PR #60 merged), MAG-219 cheaper style (PR #59 merged), MAG-220 trial admin (PR #56 merged), extras menu into MAG-204 (PR #54 merged). Remaining children MAG-217 (gallery) and MAG-218 (mirror/draw) are open Backlog tickets in their own right. The gap: the Nov 24 comment adds "the GEMS / INLAY library breadth is its own item" — Trax's emeralds, rubies, blue diamonds, colored stones as inlay/gem options, which Emerald the jeweler asked about by name Nov 23 — and no ticket in this set covers it. It is unclear whether the stones library is covered by MAG-204's catalog, by a ticket outside this set, or by nothing.
Why flag, not close: as an index this ticket is done splitting, but closing it would bury the homeless stones item. Decide: spin out a stones-library ticket, or confirm in a comment where it lives, then close the index.
Still open: MAG-217, MAG-218 (separate tickets, no work started); stones-library home.
>>>

### MAG-222 / MAG-223 / MAG-224 / MAG-225 — shared flag: PRs target main, redesign is the go-live branch
All four stay In Progress. Their PRs (#61–64) target `main`, and `redesign` is now the go-live branch (pushed Nov 30, 2d4a29c). No decision exists on record for whether these merge to `main` then get re-synced into `redesign`, or get retargeted to `redesign` directly. Merging to `main` now would strand the fixes off the go-live branch until another sync; retargeting needs a rebase onto redesign. **Needs Haleem/Oyudo's call before any of the four merges.**
Per-ticket notes: MAG-222 — PR #61, spend-up loop only on its branch, verified absent from redesign (single-attempt spend-up still in `src/lib/randomize.ts`, PR's 24-round loop absent). MAG-223 — PR #62, demo published-config fallback only on its branch (redesign still serves built-in `VVSLAB_CONFIG`). MAG-224 — PR #63, one-line-ish admin regroup, PVD checkbox still inside the Inscriptions group on redesign. MAG-225 — PR #64, Opus "APPROVE WITH FIXES", one-line F2 spread fix outstanding (`ShopEditor.tsx:887`, drops `applyBelowBase`), then merge; Haleem's refinement stands (per-shop opt-in, default plain-only). Also MAG-226 (same hole for iced opal teeth) is built after MAG-225, not before.
**Draft comment (MAG-222, adapt number/title per ticket):**
> Still In Progress — PR #61 open on main, fix not in redesign
> - Spend-up fix lives only on its branch, not in 2d4a29c
> - Open question: merge to main then re-sync, or retarget PR to redesign?
> - Full detail: docs/board-sweep-20261130.md + Agent context below
**Agent context (MAG-222; same sequencing point applies to 223/224/225):**
>>> Agent context (board sweep Nov 30, 2026)
What was checked: live Linear issue (0 comments); `gh pr view 61` (OPEN, mergeable, base main, head haleem/mag-222-randomizer-underspends-big-budgets-tighten); `src/lib/randomize.ts` on redesign at 2d4a29c vs the PR branch worktree `~/workspace/grilz-config-mag222` (commit 8c4aaa1).
Evidence: the PR branch replaces the single random upgrade attempt with a loop (up to 24 rounds, one fitting upgrade per round, climbs toward 85% of budget, never exceeds it). The redesign tree still has the old code — "try one random upgrade and keep it only when it still fits" — confirmed by direct diff. The fix is real, reviewed, and mergeable, but it is not on the branch that ships.
Why flag: the merge target is undecided. PRs #61–64 were opened against main on Nov 25, before the Nov 30 decision that redesign is the go-live branch. Merging to main now means the fix waits for another main→redesign sync; retargeting to redesign means rebasing onto redesign first. Either path works, but someone has to pick one — otherwise these four sit open while the code they fix is already live in v2 screens.
Still open: merge-target decision; then merge + verify the roll lands closer to budget on the preview (the original $5,000 → $1,510 weak roll).
>>>
**Agent context (MAG-223):**
>>> Agent context (board sweep Nov 30, 2026)
What was checked: live Linear issue (0 comments); `gh pr view 62` (OPEN, mergeable, base main, head haleem/mag-223-demo-shop-bvvslab-ignores-admin-settings); tenant config path on redesign at 2d4a29c.
Evidence: the bug is that the tenant API serves the demo shop as version 0 (built-in config), so admin edits to the demo never reach /b/vvslab. PR #62 ("bundle as fallback") is open and mergeable but unmerged, and the redesign tree still serves the built-in `VVSLAB_CONFIG`. The Nov 25 workaround (use the video demo shop, a real tenant, for colour demos) still applies.
Why flag: same merge-target question as MAG-222/224/225 — main then re-sync, or retarget to redesign.
Still open: merge-target decision; then verify an admin PVD toggle on the demo actually shows on /b/vvslab.
>>>
**Agent context (MAG-224):**
>>> Agent context (board sweep Nov 30, 2026)
What was checked: live Linear issue (0 comments); `gh pr view 63` (OPEN, mergeable, base main); `src/admin/ShopEditor.tsx` on redesign at 2d4a29c (PVD checkbox still sits in the "Extras" group after charms, with inscription styles rendered right after it).
Evidence: small layout fix, PR open and mergeable, not in redesign. No functional impact — admin-only grouping.
Why flag: same merge-target question as MAG-222/223/225.
Still open: merge-target decision; then a glance at the admin "What they sell" list to confirm PVD is its own row / with finishes.
>>>
**Agent context (MAG-225):**
>>> Agent context (board sweep Nov 30, 2026)
What was checked: live Linear issue + 4 comments; `gh pr view 64` (OPEN, mergeable, base main); `applyBelowBase` grep on redesign at 2d4a29c (zero hits).
Evidence: Haleem decided twice — Nov 25 2:05pm plain-only, then 2:07pm refined to fully customizable per shop (admin opt-in, default plain-only, matching the safe behavior). PR #64 implements the opt-in; Opus rebase review says APPROVE WITH FIXES, with one genuine fix F2: `ShopEditor.tsx:887` — the open-face labour onChange builds a fresh object without spreading, so it drops `applyBelowBase` (a shop that opts in, sets a labour, then clears it loses the opt-in silently). One-line fix, no re-review needed. The Nov 30 test pass confirms the hole is still open in code: "code currently allows what policy forbids (admin Finish fields accept a minus). No shop should set a negative style price until decided."
Why flag: same merge-target question as MAG-222/223/224 — plus F2 must land before merge.
Still open: apply F2; merge-target decision; then verify the opt-in + default plain-only on the preview. Related: MAG-226 (same hole for iced opal teeth) is built after this one, not before.
>>>

### MAG-233 — CI fails within 3 to 5 seconds on every run, never runs on the redesign branch (Backlog, FLAG)
**Evidence:** `gh run list` confirms CI still fails in 4–5s on every run including Nov 30 (PR #65). The billing/account suspicion (GitHub Actions failing since ~Oct 23, minutes/billing suspected) is still unverified — nobody has checked GitHub Settings → Billing yet. No comment drafted in the sweep; suggested next step is a human checking billing first (a code fix can't be scoped until the cause is known). Left in Backlog.

---

## 5. Recommended moves — jeweler leads (Backlog → In Progress, 17)

Rule applied: an opener sent with no reply yet stays in Backlog. A move needs a replied/engaged thread or a live shop/trial in the Engine. Trial prospects stay NOT Won until paying.

### MAG-202 — LuckeytheJeweler → In Progress
**Evidence:** Engine Verbal yes; shop live, invite accepted Nov 25 11:36am, trial ends Dec 25. Haleem sent the claim message himself Nov 25 4:49pm via TikTok DM; Luckey claimed + tested (first design request $1,200 ~11:43am Nov 25, probably him testing). Only open item: original logo file.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Shop live, invite accepted Nov 25, trial ends Dec 25
> - Only open item: ask him for the original logo file
> - Check if the $1,200 design request was him testing
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 14 comments, live Engine prospect 2f3a1a28-0f24-46a8-8203-71ebe3217a3c, outreach tracker.
Engine: Verbal yes, updated Nov 25. Next step: invite accepted Nov 25 11:36am, 30-day trial auto-started, ends Dec 25. First design request ~11:43am for $1,200, probably him testing.
Linear: was Backlog. Description is stale — it still says the price question is pending Haleem's answer. In fact Haleem answered Nov 24 ~11am, Luckey said yes to the free month ("I would to try a month free"), sent his full price list unprompted, and sent his email Luckeyshotzmedia@gmail.com ~11:07am.
Evidence: shop built and live at vvslab.magpollo.com/b/luckey-the-jeweler (v4, prices to the dollar, $50 service fee, appointment-only). Owner invite sent Nov 25 to Luckeyshotzmedia@gmail.com and ACCEPTED Nov 25 11:36am ET. PR #57 merged Nov 25 (colours on). Haleem sent the claim message himself Nov 25 4:49pm via TikTok DM. 14 Linear comments Nov 24–25 log the whole build.
Why In Progress: Engine is at Verbal yes with a live shop, an accepted invite, and a running trial — far ahead of Backlog. This is the furthest-advanced lead on the board.
Still open:
- Logo ask — original logo file (IG pic is 150x150, goes blurry big)
- Ask him if the $1,200 design request was him testing his own shop
- Extras wording — pineapple = crosshatch confirmed, Haleem's words pending for the rest
- Not Won: trial prospect, stays Verbal yes until paying ($149/mo after Dec 25)
>>>

### MAG-149 — Iced Out Customs → In Progress
**Evidence:** Engine Engaged. Inbound invite Nov 15 to Greenbriar Mall, Haleem replied asking days; in-person visit is the live next step. Quiet since Nov 15.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Inbound invite to Greenbriar Mall, Haleem replied
> - Next step: lock a day, visit with the live demo
> - Quiet since Nov 15 — chase the day, don't re-pitch
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue (0 comments), live Engine prospect 4ea0784c-744d-4218-8216-6202ac04d1c3, outreach tracker.
Engine: Engaged. Next step: confirm a day and visit Greenbriar Discount Mall in person with the live vvslab demo.
Linear: was Backlog since Nov 15. Description is accurate as far as it goes — inbound TikTok message request Nov 15 12:22pm ("Sup bro come see me, Greenbriar Discount Mall"), Haleem accepted and replied Nov 15 asking which days they are at the shop.
Evidence: inbound (not cold) — they invited Haleem in person, and he replied. That is an engaged lead with live work started, not an unanswered opener.
Why In Progress: Engine stage Engaged + Haleem's reply + a concrete next step (in-person visit). Backlog understates it.
Still open:
- No reply from them since Nov 15 — the day was never locked
- Visit Greenbriar Discount Mall with the live demo when a day is set
- Not Won: pre-trial, no prices or email yet
>>>

### MAG-150 — Gangsta Grillz ATL → In Progress
**Evidence:** Engine Engaged. Replied with buying intent, price objection handled, Haleem's reply email sent Nov 20; waiting pieces + prices.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied with buying intent, price objection handled
> - Haleem's reply email sent Nov 20
> - Still need: his pieces + prices, then build same day
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 9 comments, live Engine prospect 5d633db3-ab38-4f70-abc7-838f1fd31c03, outreach tracker.
Engine: Engaged. Next step: wait for pieces + prices; build shop same day if he sends them.
Linear: was Backlog. Description is stale — it ends at "reply in DM, lock a call" but the thread has moved well past that.
Evidence: opener Nov 15 9:41am, replied 10:55am ("I like this AI thing your doing", redoing website, "We need to implement your app" — explicit buying intent). Email Exclusivejewelry247@gmail.com given; full info email sent Nov 15 ~2:05pm. Price objection Nov 16 ($149 too expensive), free-month reframe sent Nov 16 ~10:30am. Nov 17 4:45am he asked if he needs a site up / might use Square Web. Haleem SENT the reply email (confirmed Nov 20 12:39am): no site needed, vvslab IS the site, send 5–10 pieces + prices.
Why In Progress: replied, engaged, price objection answered, waiting on his send — real two-way thread, not an unanswered opener.
Still open:
- Pieces + prices from him — build his shop same day when they land
- If he stays quiet, nudge (was due ~Nov 18, now overdue)
- Not Won: no shop built yet, no trial started
>>>

### MAG-151 — Drillem Dre → In Progress
**Evidence:** Engine Discovery. Called Nov 16, test-shop link sent, follow-up sent Nov 20; waiting his feedback.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Called Nov 16, test-shop link sent
> - Follow-up sent Nov 20
> - Still need: his feedback on the test shop
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 4 comments, live Engine prospect 863127cd-e9cd-45f7-9ff4-c3c53b634455, outreach tracker.
Engine: Discovery. Next step: wait for Dre's reply on the test shop link; if positive, build his real shop with his pieces + prices.
Linear: was Backlog. Description ends at "Haleem calls 704-606-8026 today" — that call already happened.
Evidence: replied Nov 16 9:32am dropping his number ("Call 704-606-8026"). Haleem called the same day (~2 min), logged it, pitched the free 30-day build, and sent a live test-shop link. Haleem sent the follow-up himself Nov 20 (bump was overdue since Nov 18), asking if Dre checked the link.
Why In Progress: called, test shop delivered, follow-up sent — Engine is at Discovery, ahead of Backlog.
Still open:
- Dre's feedback on the test shop — no reply since Nov 20
- If he likes it: build his real shop with his pieces + prices
- Not Won: no trial, no shop of his own yet
>>>

### MAG-152 — Nate & CO Gulf Coast → In Progress
**Evidence:** Engine Verbal yes. Shop live Nov 16, trial ends Dec 16; claim + bio link open.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Shop live Nov 16, he liked it
> - Trial ends Dec 16
> - Still open: claim + bio link
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 9 comments, live Engine prospect 9e220be8-c220-4db5-9e9f-506b180acf0b, outreach tracker.
Engine: Verbal yes. Next step: trial ends Dec 16, 2026 (one-off applied by hand Nov 25). Nothing else open on the trial.
Linear: was Backlog. Description is stale — it ends at "reply with the order-flow question" from Nov 16, before any of the real thread.
Evidence: TikTok inbound, confirmed jeweler Nov 16 9:47am. Prices + email in hand (silver/gold plating $37.50, silver+Moissanite $105, 10kt $105, 14kt $133, 18kt $225; Nathantran561@gmail.com). Shop built and LIVE Nov 16 at vvslab.magpollo.com/b/nate-co-gulf-coast — Nate: "Oh wow I actually like it". Price pushback Nov 16 (thought $200/mo, corrected to $149 + 30-day free; "price is kinda steep... is it really worth it?" but "it's an investment on website design"). Haleem sent the one-month reply Nov 16 7:20pm — seen + heart-reacted, never directly answered. Trial one-off applied Nov 25, ends Dec 16.
Why In Progress: shop live, prices in, trial running — Engine Verbal yes, far ahead of Backlog.
Still open:
- Claim + bio link (he never confirmed claiming the shop)
- He never directly answered the one-month trial question — trial was applied by hand anyway
- Not Won: trial prospect until paying
>>>

### MAG-153 — Chakadidthat → In Progress
**Evidence:** Engine Engaged. Replied "BUILD" Nov 16; waiting on ordering answer.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied "BUILD" Nov 16
> - Still need: his answer to the ordering question
> - Then send the pitch + build offer
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue (0 comments), live Engine prospect e1062f5f-f727-4254-8850-4288689bb3bf, outreach tracker.
Engine: Engaged. Next step: when he answers the ordering question, send the vvslab pitch + offer to build his shop.
Linear: was Backlog since Nov 20. Description is accurate: bot qualifier Nov 15 4:02pm, accepted Nov 16 8:02pm, replied "I make them" then "BUILD" — same trigger word Mr Frost used before signing up. Haleem replied Nov 16 9:51pm asking how customers order now.
Evidence: replied twice in one night with buying language; Haleem's ordering question is the live open thread.
Why In Progress: Engine Engaged on a replied "BUILD" — a hot inbound, not an unanswered opener.
Still open:
- His answer to the ordering question — quiet since Nov 16
- Then pitch + offer to build his shop
- Not Won: pre-trial, no prices or email yet
>>>

### MAG-154 — Solo → In Progress
**Evidence:** Engine Engaged. Pitch + price correction + STL answer all sent Nov 20; waiting on him to check demo.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Price + STL questions both answered Nov 20
> - Still need: him to check the demo and reply
> - No STL — AI design + quote only
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 3 comments, live Engine prospect 432df5c2-6356-49fc-b5d9-d716527a233c, outreach tracker.
Engine: Engaged. Next step: waiting on Solo to check the demo and reply (reply + check-it-out ask sent by Haleem Nov 20).
Linear: was Backlog. Description is stale — it ends at "awaiting his answer" to the ordering question, before the pitch and both objections.
Evidence: inbound Nov 19 6:04pm ("Interested in learning more"), confirmed he makes grillz 7:28pm. Haleem sent the pitch Nov 19 ~7:43pm. Solo replied Nov 20 11:52am ("Hi no, where do I check it out") and 1:58pm with the price objection ("Is this similar to tashvi.ai or pencil. 199/mo seems like a lot"). Correction reply sent by Haleem Nov 20 (vvslab.magpollo.com link, not $199 — $149/mo, first month free, tashvi/pencil differentiation). Nov 20 5:08pm Solo asked "Does it produce stl quality file"; STL answer sent by Haleem Nov 20 5:33pm (confirmed via screenshot Nov 23): no STL, AI design + quote only.
Why In Progress: full two-way thread with two objections answered — Engine Engaged, ahead of Backlog.
Still open:
- Solo to check the demo and reply — quiet since Nov 20 5:08pm
- Not Won: pre-trial, no prices or email yet
>>>

### MAG-159 — Money Mike → In Progress
**Evidence:** Engine Engaged. Hot inbound Nov 20, price answered same day; waiting email + prices.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Hot inbound, asked how to set it up
> - Price answered Nov 20
> - Still need: his email + prices, then build same day
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 1 comment, live Engine prospect 8b7ea206-9983-4e65-ad18-6cc0a757e2f1, outreach tracker.
Engine: Engaged. Next step: wait for Mike to send email + prices per tooth, then build his shop same day.
Linear: was Backlog. Description is stale — it says the request is "not yet accepted/replied" and Haleem "will reply himself". He already did.
Evidence: hot inbound IG message request Nov 20 12:36am on the vvslab account: "How can I set it up?" (MJ Jewelry, verified, 22K). Haleem replied overnight asking for email + prices; Mike asked "What do you charge" (12:46am). Haleem answered the morning of Nov 20: first month free, then $149/month, one order covers it; re-asked for email + prices so the shop can be built today.
Why In Progress: hot inbound who asked the price first (a buying signal per the playbook), price answered, build ask live — Engine Engaged.
Still open:
- His email + prices per tooth — quiet since Nov 20
- Build his shop same day when they land
- Not Won: pre-trial, no shop yet
>>>

### MAG-168 — El Barrio Catrin → In Progress
**Evidence:** Engine Engaged. Replied, liked the idea, asked the price; price reply sent Nov 21; waiting prices + email.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied, likes the idea, asked the price
> - Price reply sent Nov 21
> - Still need: prices per tooth + email
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 1 comment, live Engine prospect 6a200e05-b440-4114-907d-d5309a0cb084, outreach tracker.
Engine: Engaged. Next step: wait for prices per tooth + email; build shop when they land.
Linear: was Backlog. Description covers the thread through Nov 20 but not the Nov 21 price reply.
Evidence: opener Nov 15, replied Nov 16 4:42pm mistaking Haleem for a customer (asked name + number, wanted to text then call). Flip sent by Haleem Nov 18 9:06am. Follow-up Nov 20 ~5:05pm; replied Nov 20 5:13pm: "DM - I don't have a system that allows them to do that yet" (orders by DM, no ordering system). Pitch sent Nov 20 5:17pm. Replied Nov 21 12:51pm: "How much are you charging me to build this?" + "I like this idea a lot". Price reply sent Nov 21 ~1:14pm (first month free then $149/mo; send prices + email and Haleem sets it up).
Why In Progress: replied twice, asked the price, said he likes the idea — Engine Engaged, ahead of Backlog.
Still open:
- Prices per tooth + email — quiet since Nov 21
- Build his shop same day when they land
- Not Won: pre-trial, no shop yet
>>>

### MAG-184 — Rich Grillz → In Progress
**Evidence:** Engine Engaged. Replied Nov 22–23, already has a website; tandem pitch sent — vvslab works alongside it; waiting on custom-flow answer.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied Nov 22–23, already has a website
> - Tandem pitch sent — vvslab works alongside it
> - Still need: his answer on the custom flow
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 2 comments, live Engine prospect c72d397a-0e93-4f30-ba36-2abf276230b1, outreach tracker.
Engine: Engaged. Next step: watch for answer on custom-piece flow; if he bites, ask prices per tooth + email.
Linear: was Backlog. Description is stale — it still says "No reply yet" from Nov 22. He replied twice.
Evidence: opener Nov 22; replied Nov 22 10:26am (clients inquire in DMs, orders start with a molding appointment; asked if we're in the DMV). Jr replied same day (approved, short/split): ATL, all online, design + price on the page before the mold. They replied 10:39am as if he was a customer (site, price list, kit advice). Frame-break sent (approved). Nov 23 they replied "we already have a website for our clients to order from"; tandem pitch + custom-flow question sent (approved).
Why In Progress: two-way thread, frame broken, tandem pitch live — Engine Engaged, ahead of Backlog.
Still open:
- His answer to the tandem pitch / custom-flow question
- Then the ask is prices per tooth + email only
- Not Won: pre-trial, no shop yet
>>>

### MAG-185 — Grill Masters ATL → In Progress
**Evidence:** Engine Engaged. Replied "im listening", sent his email Nov 23 (thegrillmastersatl@gmail.com); waiting prices per tooth.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied "im listening", sent his email Nov 23
> - Still need: prices per tooth, then build
> - Email: thegrillmastersatl@gmail.com
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 6 comments, live Engine prospect 20375108-eb7e-4339-8c77-7de578ae6374, outreach tracker.
Engine: Engaged. Next step: follow up if no reply (+3/+7 cadence).
Linear: was Backlog. Description is stale — it still says "No reply yet" from Nov 22.
Evidence: opener Nov 22; auto-reply 8:36am (customer form link); frame-break sent Nov 22 (approved). Real reply Nov 22 6:23pm: "we have a site, but im listening". Reply sent same evening (approved): works alongside their site, not a replacement; asked how theirs works now. Nov 22 late: Haleem ran the thread — custom orders come as DMs of the idea; he offered the show-yours and they said "Sure" 9:27pm. Build ask sent Nov 23 (approved, prices + email only — pieces ask dropped per Haleem's correction). Replied Nov 23 10:26am with their EMAIL: thegrillmastersatl@gmail.com (saved in Engine). Prices per tooth still missing.
Why In Progress: engaged, email in hand, build ask live — Engine Engaged, ahead of Backlog.
Still open:
- Prices per tooth — the only missing input, then build
- Not Won: pre-trial, no shop yet
>>>

### MAG-189 — Boss Lady Grillz → In Progress
**Evidence:** Engine Engaged. Replied Nov 23 (walk-in / mail-in orders); reply sent, waiting her answer; check due Nov 26, now overdue.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied Nov 23 — walk-in or mail-in orders
> - Reply sent, waiting on her answer
> - Check was due Nov 26, now overdue
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 1 comment, live Engine prospect deae7bce-56ec-42c4-ae34-e461cc9ba5c3, outreach tracker.
Engine: Engaged. Next step: wait for mail-in flow answer; if she bites, ask prices per tooth + email.
Linear: was Backlog. Description is stale — it still says "No reply yet" from Nov 22.
Evidence: opener sent Nov 22 by Jr; replied Nov 23 7:04pm — customers walk in to her shop or mail in order. Reply sent Nov 23 (approved, verified in thread): tandem line + asked how mail-in customs work right now. Tracker flagged her check due Nov 26 — now 4 days overdue.
Why In Progress: replied with her ordering flow, reply sent, waiting on her — Engine Engaged, ahead of Backlog.
Still open:
- Her answer on the mail-in flow — quiet since Nov 23, follow-up overdue
- Then the ask is prices per tooth + email only
- Not Won: pre-trial, no shop yet
>>>

### MAG-192 — G.O.D. Grillz → In Progress
**Evidence:** Engine Engaged. Replied Nov 21 (orders by email); prices + email ask sent Nov 23; waiting.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied Nov 21: orders come by email
> - Prices + email ask sent Nov 23
> - Still need: prices per tooth + email
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 1 comment, live Engine prospect a207b14e-9615-4b1b-99d3-d84b9db09592, outreach tracker.
Engine: Engaged. Next step: follow up if still quiet; the open ask is prices per tooth + email so his shop can be built.
Linear: was Backlog. Description is accurate through Nov 21 but misses the Nov 23 ask.
Evidence: opener Nov 21; replied Nov 21 5:56pm: "Email mostly" (orders by email). Haleem sent the pitch Nov 21 6:10pm — but that pitch did NOT ask for prices per tooth + email. The ask went out Nov 23, verified in the DM thread: "send me your prices per tooth and your email and ill build yours today". Waiting since.
Why In Progress: replied, pitch + build ask both sent — Engine Engaged, ahead of Backlog.
Still open:
- Prices per tooth + email — quiet since Nov 21
- Build his shop same day when they land
- Not Won: pre-trial, no shop yet
>>>

### MAG-194 — Grillzngemskenya → In Progress
**Evidence:** Engine Engaged. Replied "I make them", pitch sent Nov 23; waiting answer. Kenya-based — note the time zone on follow-ups.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied "I make them", pitch sent Nov 23
> - Still need: her answer on how customers order
> - Kenya-based — note the time zone on follow-ups
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 1 comment, live Engine prospect d4d1cac3-caee-4e0a-9bca-e0587c1ef5aa, outreach tracker.
Engine: Engaged. Next step: (blank in Engine — waiting on their answer to the pitch).
Linear: was Backlog. Description is current: Kenya-based grillz maker, came in via a comment reply Nov 19, qualifier answered Nov 23: "I make them". Pitch sent Nov 23 with Haleem's approval (design + price on their page instead of DMing first; asked how customers order now).
Evidence: comment thread verified in IG Nov 23; pitch sent and verified in thread.
Why In Progress: replied, pitch sent — Engine Engaged, ahead of Backlog.
Still open:
- Their answer to the ordering question
- Then the ask is prices per tooth + email
- Not Won: pre-trial, no shop yet
>>>

### MAG-195 — themintboy / Isa Hamdan → In Progress
**Evidence:** Engine Qualified. Runs a shop, bump sent Nov 23; waiting shop name + metals. Note: same lead as MAG-130 — see the flag in §6.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Runs a shop, bump sent Nov 23
> - Still need: shop name + gold, silver or both
> - Note: same lead as MAG-130 — see the flag there
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue (0 comments), live Engine prospect e384897e-af27-442a-8a65-fd031b11562c, outreach tracker.
Engine: Qualified. Next step: build his shop when he answers (shop name + metals).
Linear: was Backlog. Description is current: Isa runs a shop; the Nov 11 pre-build offer asked his shop name and whether he does gold, silver or both — he never answered, so the Engine next step (due Nov 13) went overdue. Follow-up bump sent Nov 23 with Haleem's approval, verified in thread: "yo isa, still wanna get your page up" / "just need your shop name and whether you do gold, silver or both and ill build it". Waiting since.
Evidence: qualified Nov 11–12 — he said "I run a shop" (Nov 11, 3:11am) in reply to the qualifying question; pre-build offer sent Nov 11; bump sent Nov 23.
Why In Progress: Qualified in the Engine with a live follow-up thread and a dated next check (Nov 26) — ahead of Backlog.
Still open:
- Shop name + gold/silver/both — build his shop when he answers
- Next check Nov 26 if quiet — now overdue
- Duplicate: MAG-130 is the same lead (same person, same Engine prospect). MAG-195 is the live thread; MAG-130 is flagged, do not close either until one ticket is picked to survive
- Not Won: pre-trial, no shop yet
>>>

### MAG-199 — Gleeful Grillz → In Progress
**Evidence:** Engine Engaged, phone saved. Replied Nov 23, frame break sent by Haleem; waiting answer on the call-in flow. Note: same lead as MAG-174 — see the flag in §6.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied Nov 23, frame break sent by Haleem
> - Still need: his answer on the call-in flow
> - Note: same lead as MAG-174 — see the flag there
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue (0 comments), live Engine prospect f8770f90-8d2f-437d-92b4-d191f11b708c, outreach tracker.
Engine: Engaged, phone saved. Next step: watch for reply to the call-in flow question; if he bites, ask prices per tooth + email.
Linear: was Backlog. Description is current: opener Nov 21; replied Nov 23 "Phone, dm and website" to the ordering question. Haleem asked how custom orders (customer brings their own design) are taken; Gleeful answered in customer frame with shop line 954-980-8995 + WhatsApp. Haleem sent the frame break himself (not trying to order — customers design the piece and see the price on your site instead of calling in) + a closing question on the call-in flow. Waiting since.
Evidence: replied, frame broken by Haleem himself, closing question live.
Why In Progress: engaged two-way thread with Haleem running it — Engine Engaged, ahead of Backlog.
Still open:
- His answer on the call-in flow
- Then the ask is prices per tooth + email
- Duplicate: MAG-174 is the same lead (same Engine prospect f8770f90, stale "no reply yet" description). MAG-199 is the accurate ticket; MAG-174 is flagged, do not close either until one ticket is picked to survive
- Not Won: pre-trial, no shop yet
>>>

### MAG-200 — Made by Earthgod → In Progress
**Evidence:** Engine Engaged. Replied Nov 23, ordering question sent; check due Nov 26, now overdue.
**Draft comment (short):**
> Moved to In Progress. Details in Agent context below + docs/board-sweep-20261130.md
> - Replied Nov 23, ordering question sent
> - Still need: his answer, then prices + email
> - Check was due Nov 26, now overdue
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue (0 comments), live Engine prospect bf3ebf6e-6694-460c-aa4a-c9b4a49baa50, outreach tracker.
Engine: Engaged. Next step: wait for ordering answer; if he bites, ask prices per tooth + email.
Linear: was Backlog. Description is current: TikTok DM thread Nov 23, message request accepted 6:21pm, qualifier confirmed he makes grillz, Haleem sent the ordering question ("how do your customers order from you right now, just dms?"). 364 followers, DR flag.
Evidence: replied same night; ordering question is the live open thread.
Why In Progress: replied and engaged with a dated next check (Nov 26) — Engine Engaged, ahead of Backlog.
Still open:
- His answer to the ordering question — check due Nov 26, now overdue
- Then the ask is prices per tooth + email only
- Not Won: pre-trial, no shop yet
>>>

---

## 6. Flags — jeweler leads (left as-is, needs a decision)

### MAG-130 — themintboy / Isa Hamdan — FLAG (duplicate of MAG-195)
**Problem:** MAG-130 and MAG-195 are the same lead — Isa Hamdan (@themintboy), verified, 18K. Same person, same open ask (shop name + gold/silver/both), same Engine prospect e384897e (Qualified). MAG-130 (In Progress) holds the Nov 11–12 history: he said "I run a shop" Nov 11 3:11am, pre-build offer sent Nov 11. MAG-195 (Backlog → In Progress, §5) holds the live thread: the Nov 23 bump, verified in the DM thread.
**Why flag, not close:** the lead is live and Qualified — closing either ticket outright would be wrong (not Won, not Lost). Only the duplication is the problem, and which ticket survives is a call for the live review.
**Also:** the tracker says MAG-195 was created Nov 23 because "he had no issue before" — that is wrong, MAG-130 already existed. Worth one line correcting the tracker.
**Draft comment (short):**
> No move — duplicate. Details in Agent context below + docs/board-sweep-20261130.md
> - Same lead as MAG-195, same Engine record
> - MAG-195 has the live Nov 23 bump
> - Pick one ticket to survive, merge the thread
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue + 1 comment, live Engine prospect e384897e-af27-442a-8a65-fd031b11562c (Qualified), outreach tracker.
Problem: MAG-130 and MAG-195 are the same lead — Isa Hamdan (@themintboy), verified, 18K. Same person, same open ask (shop name + gold/silver/both), same Engine prospect. MAG-130 (In Progress) holds the Nov 11–12 history: he said "I run a shop" Nov 11 3:11am, pre-build offer sent Nov 11. MAG-195 (Backlog, recommended → In Progress) holds the live thread: the Nov 23 bump, verified in the DM thread.
Why flag, not close: the lead is live and Qualified — closing either ticket outright would be wrong (not Won, not Lost). Only the duplication is the problem, and which ticket survives is a parent call.
Note: the tracker says MAG-195 was created Nov 23 because "he had no issue before" — that is wrong, MAG-130 already existed. Worth one line correcting the tracker.
Still open: shop name + metals; build when he answers; next check Nov 26 (overdue).
>>>

### MAG-174 — Gleeful Grillz — FLAG (duplicate of MAG-199)
**Problem:** MAG-174 and MAG-199 are the same lead — Gleeful Grillz (@gleefullgrillz). Same person, same Engine prospect f8770f90 (Engaged). MAG-174 (Backlog) still says "No reply yet" in its description — stale, wrong since Nov 23. MAG-199 (Backlog → In Progress, §5) has the accurate thread: replied Nov 23, frame break sent by Haleem, waiting on the call-in flow answer.
**Why flag, not close:** the lead is live and Engaged — closing either ticket outright would be wrong (not Won, not Lost). Only the duplication is the problem, and which ticket survives is a call for the live review.
**Draft comment (short):**
> No move — duplicate. Details in Agent context below + docs/board-sweep-20261130.md
> - Same lead as MAG-199, same Engine record
> - MAG-199 has the real Nov 23 thread
> - Pick one ticket to survive, merge the thread
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked Nov 30: live Linear issue (0 comments), live Engine prospect f8770f90-8d2f-437d-92b4-d191f11b708c (Engaged), outreach tracker.
Problem: MAG-174 and MAG-199 are the same lead — Gleeful Grillz (@gleefullgrillz). Same person, same Engine prospect. MAG-174 (Backlog) still says "No reply yet" in its description — stale, wrong since Nov 23. MAG-199 (Backlog, recommended → In Progress) has the accurate thread: replied Nov 23, frame break sent by Haleem, waiting on the call-in flow answer.
Why flag, not close: the lead is live and Engaged — closing either ticket outright would be wrong (not Won, not Lost). Only the duplication is the problem, and which ticket survives is a parent call.
Still open: his answer on the call-in flow; then prices per tooth + email.
>>>

### Lawrence Turner (IG @weezywitdadrip) — CREATE a ticket (no Linear ticket exists)
**Why:** JEWELER, not a customer — he wants the pricing software for his own site. Engine `a5854ea0-47ac-4139-8be0-af80e217163e`, stage Discovery, next-step date Dec 1. Email Weezywitdadrip@gmail.com. Prices: $50/tooth plain, $85 and up iced — but thin, no metal breakdown, so the shop can't be priced correctly yet. Follow-up DM sent Nov 30 asking for the metal breakdown (silver vs gold vs 10k; iced price by metal). He also asked Nov 30 6:39pm "so you can create just about any style and it will price them" — unanswered directly so far.
**Suggested title:** "Lead: Lawrence Turner (@weezywitdadrip) — jeweler, Discovery, waiting on metal breakdown". **Suggested status on creation:** In Progress (live thread, Dec 1 next step).
**Agent context for the new ticket:**
>>> Agent context — board sweep Nov 30, 2026
Lawrence Turner (IG @weezywitdadrip) is a JEWELER. Inbound Nov 30 4:37pm on Haleem's personal IG asking about "VVS LABS Grillz pricing" — he wants the pricing software for his own jewelry website, for his customers. Pain-first thread, all approved + verified: he gets customers via business cards + word of mouth, they text him for prices; pain admitted Nov 30 6:21pm ("getting a whole lot more text from people asking for pricing"). Ask sent Nov 30 ~6:55pm (prices per tooth + email). He replied Nov 30 7:06–7:10pm: $50/tooth plain, $85 and up iced; email weezywitdadrip@gmail.com; "Bro that's love i appreciate the 30 days free". Follow-up sent Nov 30 ~7:49pm asking for the metal breakdown (silver vs gold vs 10k; iced price by metal). Shop build waits on that.
Still open: metal breakdown; his 6:39pm question ("so you can create just about any style and it will price them") — answer plainly (yes, any style, it prices it live) if he stalls. When the breakdown lands: build his shop + send the claim link. Not in Linear yet — this ticket is the fix for that.
>>>

### Tyler Irving (Twothejeweler) — VERIFY before creating a ticket
Inbound Oct 28 after a trial reel on Haleem's main account; Haleem replied, Tyler went quiet, no reply as of Oct 30 check. No Engine record found and no ticket in this sweep's sets. Check whether a ticket exists outside the swept sets before creating one.

### Watch items (no status change)
- **MAG-132 Emerald — opals/stones still off.** Nov 24–25 comments: her shop config is plain-only / solid-only, so she can't offer iced, opals, open face. Don't switch them on until she sends real prices (the $90 opal / $75 moissanite in config are builder defaults, not hers). Domain fix: she said yes Nov 23, walkthrough still to do.
- **MAG-162 Gibson Global — handle unreachable.** Opener sent Nov 15, but no thread in the @vvslab.ai inbox and the profile lookup returns empty. Get a current handle before contacting again.
- **MAG-158 Benyona — not a lead, keep as referral source.** Large stones only, no grillz; polite close sent Nov 22, Engine moved to Nurture. His referral (Gabby Elan, MAG-193) is the live thread — intro details still awaited.
- **MAG-193 tracker stage is stale** — tracker says Target, live Engine says Contacted (first touch sent Nov 22, no reply yet).
- **Descriptions still saying "no reply yet" after replies landed Nov 22–23:** MAG-174, MAG-184, MAG-185, MAG-189. The move comments in §5 cover the current state; the descriptions should be fixed when the tickets are touched.
- **Overdue follow-ups (tracker, Nov 30):** Nov 22 group +7 and +3 both unlogged (11 shops), Nov 21 group +7 and +3 both unlogged (7 shops), Batch 3 +14 unlogged (6 shops). The LEAVE tickets stay in Backlog because no reply came in — but the follow-ups themselves are overdue work, not a status question.
- **Batch 2 warm-up candidates — no tickets yet, correctly.** 14 shops (GOLDRICH JR, The IGT, Dayyani, UNIK, Riki, Iceman Nick, Joseph, Joey, Christian, SSS, Gold Head, Glider, Granz, Moissanite Bazaar) are still `new`/unverified in the tracker — warm-up due, eyeball before any send. No ticket needed until one is contacted.

---

## 7. Leave + short comment — older / other set (no status change)

### MAG-121 — MD Jewels: waiting on Mo (Todo, LEAVE + tick "password off" checkbox)
Site went live Nov 6 (password-off done); photos, clothes, payments call, shoot still wait on Mo; free window ends ~Dec 4.
**Draft comment (short):**
> Sweep Nov 30:
> - Site went live Nov 6, password off — that part is done
> - Still waiting on Mo: photos, clothes, payments call, shoot
> - Free small changes end ~Dec 4
> - Left open, waiting on Mo
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue + 1 comment (Nov 5 photo brief). Split out of MAG-120 (Done) so that ticket could close.
What I verified: mdjewels.co went live Fri Nov 6, password off, on Mo's birthday — so the "take the password off" item is done and can be ticked. Everything else waits on Mo: photos/videos, clothing products, Shopify Payments setup on a call, and booking the 30-min content shoot (Mo agreed).
Still open: Mo's photographer brief is in the Nov 5 comment (dark background, vertical, hanger/mannequin, front/back/detail, full-quality files, Mo's cost). Fallback if the photographer falls through: test matching his iPhone shots to the jewelry look.
Deadline that matters: small changes are free until ~Dec 4 (30 days from the Nov 4 call). Chase before then. The $175 montage quote is separate — see MAG-126.
Next step: Haleem calls Mo. Not a close-candidate — it waits on Mo's action, not just a test.
>>>

### MAG-122 — MD Jewels: item-number Liquid block → snippet (Backlog, LEAVE)
"Do after launch Nov 6" gate has passed; zero comments, untouched since Nov 4, no evidence of work. Still valid cleanup.
**Draft comment (short):**
> Sweep Nov 30:
> - Launch gate passed (site live Nov 6)
> - Snippet move still not started, no comments
> - Left in Backlog, still valid cleanup
> - Pick up when someone has a dev slot
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue, 0 comments, untouched since Nov 4. The item number works today as a Custom Liquid block, but the theme editor stores it as a minified script inside templates/product.json (PR #4) — it can't be reviewed in git, and Mo could delete it by accident editing the product template.
The move: snippets/item-number.liquid, rendered from the product info block. Keep behavior: "Item # <SKU>" in small gray caps, updates on variant change, hidden when SKU is blank, contrast stays AA (4.89:1).
The description said do this after launch (Nov 6), not before — that gate has passed. No evidence anyone started. Stays Backlog; after the move, verifying it is just checking a product page, but it stays open until the work is done.
>>>

### MAG-125 — Publish notice of incorporation, $40, late (Todo, LEAVE + fix stale description)
Latest Haleem comment (Nov 5, 17:02) says Dacula/Gwinnett → Gwinnett Daily Post; description still says Decatur/The Champion; notice never sent, no affidavit. **Description fix needed:** change Decatur/DeKalb/The Champion to Dacula/Gwinnett/Gwinnett Daily Post before anyone acts.
**Draft comment (short):**
> Sweep Nov 30:
> - Latest word (Nov 5, 17:02) is Dacula, Gwinnett County
> - Paper is the Gwinnett Daily Post, not The Champion
> - Description still says Decatur — needs a fix
> - Notice still not sent, no affidavit saved
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue + 2 Haleem comments from Nov 5. The first (17:01:51) said Decatur / DeKalb County / The Champion. The second (17:02:27) corrected it to Dacula, Gwinnett County / Gwinnett Daily Post — the later comment wins, and it matches Haleem having lived in Dacula. The description still carries the Decatur version and must be updated to Dacula/Gwinnett before anyone acts.
Still to do: confirm the county on the Secretary of State record, send the notice text + $40 to the paper, get an affidavit of publication, save it with company records. Notice runs once a week for two weeks.
Why it isn't urgent but isn't done: a missed notice does not undo the incorporation (O.C.G.A. § 14-2-201.1), but banks and lenders can ask for proof of publication.
Do not confuse with MAG-124 (Georgia annual registration 2026 — Done). That is a different filing. This ticket stays open until the notice runs and the affidavit is saved.
>>>

### MAG-126 — MD Jewels upsells (Todo, LEAVE + tick "sends the offer text")
$175 montage quote sent to Mo, no response; Mo's rule — price in writing + yes before any paid work.
**Draft comment (short):**
> Sweep Nov 30:
> - $175 video montage quote sent to Mo
> - No reply yet
> - Still needs Mo's yes before any work starts
> - Next step: Haleem calls Mo
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue, 0 comments. The $175 hero video montage quote is sent to Mo with no response (per Nov 30 record). That ticks the "Haleem sends the offer text" box — the montage quote is out.
The rule from Mo's $690 pushback ("you gotta tell me the price before you do stuff"): every upsell gets a price in writing and a yes before any work starts. Prices on the ticket: montage $175, branded drop page $100, bundle $250, monthly care plan $150/mo (not pitched yet).
On a yes: get his clips (Drive or WeTransfer) and collect a deposit first, then deliver the montage, then pitch the care plan once it's live.
Free items promised separately (not upsells): clothes collection + checkout once the photographer's photos arrive, and help setting up Shopify Payments — see MAG-121. Not a close-candidate — it needs Mo's decision.
>>>

### MAG-139 — Lock the open Growth Partner terms (Backlog, LEAVE + tick decided checkboxes)
CO comment Nov 12 decided 4 of 5 terms; only UK currency/fees open; description checkboxes don't reflect the decisions (tick the decided ones). Notion copy blocked, no free blocks.
**Draft comment (short):**
> Sweep Nov 30:
> - 4 of 5 terms decided Nov 12 (see CO comment)
> - Only UK currency + transfer fees still open
> - Description checkboxes are stale, need ticking
> - Notion copy blocked, no free blocks
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue + CO comment Nov 12. Decided: 6-month commission window from the client's first payment (covers Blueprint, Sprint, change orders, Care); Care rate flat 8% whichever tier the partner earned; partner pay is a pre-approved direct project cost before team splits, NOT from the 30% Acquisition Pool; existing leads earn nothing if the business had activity in MGP or Linear in the last 90 days, but origination (8%) if quiet 90+ days and the partner revives it.
Still open: UK payments — currency (USD or GBP) and who absorbs transfer fees.
Two corrections to carry: the Blueprint fee is credited toward the Sprint, so a Blueprint → $20,000 Sprint client pays $20,000 total, not $23,500 — commission is on the total actually collected. Care pricing is now Essentials $500/mo (mandatory) and Care+ $1,000/mo (optional) — partner examples must use these.
Description checkboxes still show only the window as decided — tick the other three decided items. Still to do: copy the decisions into the Team Operating Policy in Notion (blocked — workspace is out of free blocks). Stays Backlog until the UK term closes.
>>>

### MAG-105 — Demo: redo VVS Lab configurator video for LinkedIn Featured (Todo, FLAG)
No recording/swap evidenced; the builder it would record is now the redesign v2, so an old-builder video would be stale. **Needs Haleem: redo on v2 or drop.**
**Draft comment (short):**
> Sweep Nov 30:
> - Old configurator video still in LinkedIn Featured
> - Builder it would record is now the v2 redesign
> - No recording or swap evidenced
> - Needs Haleem: redo on v2 or drop
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue, 0 comments, untouched since Nov 11. Asks to record the current builder at vvslab.magpollo.com (?mp_internal=1): 3D design → instant quote → jeweler order card; check nothing conflicts with work IP or rights; swap it into LinkedIn Featured; update or redirect the old commerce.magpollo.com/watch page if it still exists.
What changed since: the builder moved to the redesign v2 (MAG-147; mobile UX fixes merged Nov 30, PR #65). A recording of the old builder would be stale on arrival.
Related to MAG-135 (LinkedIn content plan). Flagged, not moved — Haleem decides whether a v2 recording is worth doing or the ticket drops.
>>>

### MAG-57 — Follow up with recent event connections, e.g. David Blaine / Thriftship (Todo, FLAG)
Sep–Oct event connections, 7+ weeks old, 0 comments, no list or follow-ups evidenced anywhere. **Needs Haleem: follow up or close as stale.**
**Draft comment (short):**
> Sweep Nov 30:
> - From Sep–Oct events, 7+ weeks old now
> - No list, no follow-ups logged anywhere
> - These leads are going cold if not already
> - Needs Haleem: follow up or close as stale
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue, 0 comments, untouched since Nov 11. Asks to list new LinkedIn connections from 4–5 late Sep–Oct events (where met, company, pain), send each a relevant follow-up, and log each in the Founding Client Pipeline sheet with a dated next action. None of the three steps is evidenced.
Named lead: David Blaine (Thriftship advisor) — Thriftship is exploring AI agents over IG DMs, a fit for the approval-gate proof.
Focus is now jewelers-first, so non-jeweler operator follow-ups are deprioritized but not killed. Flagged, not moved — Haleem decides: revive with a real list, or close as stale.
>>>

### MAG-135 — Start the LinkedIn content plan, Tue/Wed/Thu (Todo, FLAG)
Plan said start after Nov 12; no start date ever set, no posts evidenced, 0 comments. **Needs Haleem: start, park, or drop** (operator LinkedIn plan vs jewelers-first focus).
**Draft comment (short):**
> Sweep Nov 30:
> - Plan says start after Nov 12
> - No start date ever set, no posts evidenced
> - Operator LinkedIn plan vs jewelers-first focus
> - Needs Haleem: start, park, or drop
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue, 0 comments, untouched since Nov 11. Plan: Haleem posts 3x/week from his profile, company page reposts, ~1 hr/week. Tue/Thu PDF carousels (middle funnel), Wed written post alternating story/belief vs result/objection/FAQ, daily replies in the first hour + 3–5 useful comments on ICP accounts. No "comment X" bait, no generic AI posts on LinkedIn (March 2026 update penalizes both).
Open items from the doc, never decided: profile leads / page reposts, start date, Claude drafts the Wednesday post, which real numbers are shareable, whether/when Charles joins.
Run order said the VVS Lab sprint comes first, start after Nov 12 unless the meeting decides otherwise — no decision recorded. Related: MAG-105 (LinkedIn Featured demo), MAG-116 (Done, @magpollotech relaunch). Flagged — Haleem decides start, park, or drop given the jewelers-first focus.
>>>

### MAG-104 — Demo: outbound sales system, realtor-framed (In Progress, FLAG)
One Nov 4 comment that is only a file upload (UUID filename, no text); checklist all unchecked; can't verify what the file is. **Needs CO to confirm** whether the demo is recorded. Blocks MAG-108.
**Draft comment (short):**
> Sweep Nov 30:
> - In Progress since Oct 28
> - One upload Nov 4, no note on what it is
> - Can't tell if the demo is recorded or not
> - Left In Progress, needs CO to confirm
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue + 1 comment (Nov 4, bare file upload with a UUID filename and no text — content could not be verified from the upload alone). Checklist all unchecked: open on the realtor's problem, one prospect becoming a complete record, draft in their voice + human approval step (nothing auto-sends), cadence + stop on reply + clear next action, proof line about the Fortune-500 no-auto-send environment. Demo data only, no work data or internal screens.
No update in 26 days. Blocks MAG-108 (realtor outreach uses this demo as proof). Needs CO to say whether the Nov 4 file is the demo and what is left. Stays In Progress until confirmed — and never close without watching the demo (Haleem-test rule: it stays open until he tests it).
>>>

### MAG-103 — Refine the MGP outbound engine for demos/practical use (In Progress, FLAG)
0 comments, untouched since Nov 2 (28 days), one-line description with no checklist or acceptance criteria. **Needs CO status check** (still active, parked, or done in practice — if parked, it belongs in Backlog).
**Draft comment (short):**
> Sweep Nov 30:
> - In Progress since Oct 28
> - No comments, no updates since Nov 2
> - One-line description, no checklist
> - Left In Progress, needs CO status check
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue, 0 comments, untouched since Nov 2 (28 days). Description is one line: "Refine the outbound engine for MGP, bringing it to a demoable and usable standard." No acceptance criteria, no checklist, no evidence of work either way.
Sibling MAG-104 (the demo built on this engine) has a Nov 4 upload, but nothing confirms the engine's state. Needs CO to confirm: still active, parked, or done in practice. If parked, it belongs in Backlog. No move now — no evidence either way, so it stays In Progress.
>>>

### MAG-109 — Business cards with QR to the Let's Build page (In Progress, FLAG)
0 comments, untouched since Nov 9 (21 days); design/order not evidenced; description says owner unassigned while status says In Progress / assignee CO. **Needs CO status check.**
**Draft comment (short):**
> Sweep Nov 30:
> - In Progress since Oct 28
> - No comments, no updates since Nov 9
> - Card design + order not evidenced
> - Left In Progress, needs CO status check
> Full check: docs/board-sweep-20261130.md + Agent context below.
**Agent context:**
>>> Agent context — board sweep Nov 30, 2026
Checked live issue, 0 comments, last touched Nov 9 (21 days). Checklist unchecked: design the card (name, role, Magpollo one-liner, phone, email), QR to the simplified Let's Build page using a short stable URL, optional VVS Lab version (QR to vvslab.magpollo.com), order a small first run.
Two things to clear up: the description says "Owner: unassigned. Assign at the next meeting" while the ticket is In Progress with CO as assignee — those disagree. The QR target itself exists (MAG-102 simplified the Let's Build form to 3 fields — Done Nov 2), so the blocker is design/order, not the page.
Needs CO/Haleem to confirm whether design started. Stays In Progress — no move without evidence. Note the related but separate MAG-144 (Growth Partner cards, Backlog).
>>>

---

## 8. Left alone — no change, no comment

### Build / redesign set
- **MAG-217 / MAG-218** (Backlog): Trax items 7–8 (gallery, mirror/draw), no work started, no comments. Post-go-live.
- **MAG-221** (Backlog): proven pricing bug (mixed quoted/unquoted set-price keys; engine $1,925 vs per-tooth $1,914.33, and $2,925 vs $3,021 — undercharge $96 in one case). No fix started. Leave, but it's the top priority candidate once go-live lands.
- **MAG-226** (Backlog): same below-base hole as MAG-225 but for iced opal teeth; explicitly "build after" MAG-225. No work started.
- **MAG-227** (Backlog): 14 extras descriptions confirmed wrong (pineapple is a crosshatch cut, not a fruit motif; princess/nugget read as invented). No fix started — needs Haleem's words first (also noted on MAG-232).
- **MAG-140 / MAG-141 / MAG-143 / MAG-145** (Backlog): growth-partner program (agreement, tax/payouts, booking links, onboarding packet). No work started, no comments, separate workstream from the builder.
- **MAG-92 / MAG-93** (Backlog): SEO + AEO and its foundation. No work started. Note: both descriptions quote $199/mo + 14-day trial as the copy to ship — that must follow the open offer decision (30d/$149 vs 14d/$199) when built.
- **MAG-113** (Backlog): sales call copilot. No work started, no comments.
- **MAG-134** (Todo): site analytics (PostHog filter stale, Vercel Analytics off). No work started, no comments.
- **MAG-43 / MAG-39 / MAG-42** (Backlog): old portfolio/site items (post-launch content TODOs, Qualifies.me recording, Hoopzy attract mode). No work started.
- **MAG-19 / MAG-30 / MAG-44 / MAG-45 / MAG-46 / MAG-47 / MAG-58 / MAG-59 / MAG-13 / MAG-60** (Backlog): all Imaan (account backup, friend nudges, Liquid Glass, skeletons, error handling, onboarding polish, invite flow, app-wide polish, Kling reels, IG automation). No work started on any, no comments on any. Note: MAG-13 was listed in the Done spot-check by mistake in one pass — it is live Backlog, verified here.

### Jeweler leads — opener sent, no reply yet (stay in Backlog)
MAG-155 sharkwitvon, MAG-156 IceByAceCo., MAG-157 PHARMACY R US (qualifier sent, jeweler status unconfirmed), MAG-160 Dino's, MAG-161 Anna's, MAG-162 Gibson Global (handle unreachable — verify before any more outreach), MAG-163 Grill Army, MAG-164 Mr Bling, MAG-166 Gemini, MAG-167 Scotty, MAG-170 Luxe, MAG-171 Luxury Originals, MAG-172 Grillz MD, MAG-173 GotGrillz, MAG-175 Dr Grillz, MAG-176 Grillz by Elle, MAG-177 1K Da Jeweler, MAG-178 Mobile Gold Grillz, MAG-179 Pearl Set Studio, MAG-180 Loud Mouth LDN, MAG-181 Traplife CLT, MAG-182 Benzino, MAG-183 Gold Teeth Gallery, MAG-186 Dtown, MAG-187 Pristine, MAG-188 Grillz Masters, MAG-190 Palm Beach, MAG-191 Rockk Customz, MAG-193 Gabby Elan (first touch Nov 22, no reply yet). Also MAG-158 Benyona Diamonds (Nurture — not a vvslab fit, referral source only) and MAG-80 Sales run routes (route plan only; MAG-79 covers the run).

### Older / other set
- **MAG-142** (Backlog): 20-name Growth Partner list — not started, blocked on founders each naming 5 warm names. Valid prerequisite for MAG-136/146.
- **MAG-144** (Backlog): Growth Partner business cards — depends on MAG-143 booking links + signed partners (MAG-146); neither exists yet.
- **MAG-146** (Backlog): recruit/sign/onboard first 3 Growth Partners — partners still TBD; can't start until MAG-142 list + MAG-139 terms land.
- **MAG-107** (Todo): ICP hands-off operators — 0 comments, checklist unchecked, no evidence the playbook doc was updated; still referenced by MAG-108/137.
- **MAG-108** (Todo): realtor outreach 40-target list — list not built; depends on MAG-104 demo (In Progress) and MAG-107 ICP.
- **MAG-138** (Todo): "When to bring my name up" video — script drafted in description, not recorded; also feeds the (dormant) growth-partner onboarding kit. Still valid, small.
- **MAG-137** (Todo): discovery — Donny's employer (possible law practice). Casual-ask ticket, 0 comments, no evidence the questions were asked; still valid, tiny.
- **MAG-110** (Todo): team rhythm async Discord updates. 0 comments; "pin template in Discord" unverified; team is now Haleem + Oyudo + agents, so the premise may be dated — but no decisive evidence to move it.
- **MAG-111** (Todo): record + summarize every meeting/call into Linear. 0 comments; the automation (Discord bot/Meet + Whisper → Claude → Linear → Discord) was never evidenced as built, even though manual meeting summaries do land in Linear now.
- **MAG-112** (Todo): better discovery (qualify budget + pain before proposing). 0 comments; one-page call sheet + team role-play not evidenced; the pain-first practice evolved separately (Nov 30 rule) but the ticket's deliverables aren't verifiably done.
- **MAG-101** (Todo): follow-up as core pipeline work (dated next action per lead). 0 comments; named loops still open (Mo — Haleem to call, don't text; Ceddy/Argie pricing objection; MAG-57 event connections). The practice it describes is still the gap.

### Not touched (per sweep rules)
MAG-203 (holiday promo — work in progress, 3 months $299 picked Nov 30, test email being built), MAG-235 (news-jump video ideas — just created Nov 30), MAG-165 Svmba (blacklisted, never contact), MAG-228/229/232 (already Done / In Progress as decided — see §1; MAG-229 stays open for Haleem's Dec 1 test). MAG-55 and MAG-123 (Canceled) left alone. MAG-196 and MAG-197 (Duplicate) left alone.

---

## 9. Done spot-check — 83 checked, no stale Done found

Spot-checked MAG-117, 120, 94, 98, 99, 115, 50, 48, 148, 70, 97, 96, 90, 95, 76, 89, 91, 88, 78, 82, 81, 49, 54, 51, 85, 83, 75, 77, 87, 86, 84, 73, 52, 74, 65, 71, 68, 53, 66, 64, 62, 69, 63, 61, 28, 7, 67, 100, 102, 5, 6, 8–12, 14–18, 20–27, 29, 32–38, 40, 41, 1–4. Titles + Done status look consistent throughout (MD Jewels Done work matches the Nov 6 live site; Imaan Done work matches the Nov 8 App Store acceptance; early product/pricing/Stripe Done work matches known live state). **None flagged as stale.**
Anomaly caught during the check: MAG-13 was listed in the Done spot-check by one pass but is live Backlog ("Fix and finish the Kling reel assets (watermark removal)") — verified in §8, no work started, left in Backlog.

---

## 10. Flag list — needs Haleem's decision (for the live review)

1. **MAG-222/223/224/225 merge target** — PRs #61–64 target `main`, redesign is the go-live branch. Merge to main then re-sync, or retarget to redesign? Plus MAG-225's one-line F2 fix must land before merge.
2. **MAG-201 GEMS/INLAY library** — spin out a stones-library ticket, or confirm where it lives, then close the index.
3. **MAG-130 vs MAG-195 (theMintboy)** — pick one ticket to survive, merge the thread.
4. **MAG-174 vs MAG-199 (Gleeful)** — pick one ticket to survive, merge the thread.
5. **Lawrence Turner ticket** — create it (suggested title + status in §6) or fold him into an existing ticket.
6. **MAG-105 LinkedIn demo** — redo on v2 or drop.
7. **MAG-57 event connections** — follow up or close as stale (David Blaine / Thriftship).
8. **MAG-135 LinkedIn content plan** — start, park, or drop.
9. **MAG-104 / MAG-103 / MAG-109** — need CO's status check (demo file? engine state? card design started?).
10. **MAG-233 CI** — check GitHub Settings → Billing before scoping any code fix (CI fails in 4–5s on every run).
11. **MAG-227 extras descriptions** — Haleem's words needed (princess/nugget/starburst/enamel-fill) before the fix can start.
12. **MAG-125 incorporation notice** — approve the Dacula/Gwinnett correction (description still says Decatur).
13. **Tyler Irving** — verify whether a ticket/Engine record exists before creating one.
14. **MAG-230 parity scope** — live-site F1/N3 walks + L3 pinning still open; "parity green" must not be read as "prices are right."
15. **Offer decision (MAG-211)** — 30d/$149 vs 14d/$199, path-dependent (30d true for claim-link signups only). Blocks any signup demo. Documented in `~/workspace/redesign-sync/offer-copy-decision.md`.

---

## 11. Method notes + discrepancies found

- Board re-pulled with limit 250 (hasNextPage false): 235 issues total. First list was capped at 100 — the sweep covers all 235 including the 16 Todo issues.
- Engine stage list pulled live: Verbal yes 4, Engaged 14, Contacted 31, Qualified 2, Proposed 1, Discovery 2, Target 21, Lost 4, Nurture 2.
- **Linear vs notes on MAG-230:** the Nov 26 description says Luckey $1,300/$1,850/$1,460 didn't match on redesign; the Nov 30 parity test + report now show them matching — the discrepancy is resolved by the new work, not a conflict.
- **MAG-229 vs the original brief:** the brief said "should be Done" but Haleem reopened it to In Progress Dec 1 04:47 UTC for his Dec 1 test — verified live, `completedAt: null`. Treated as open per his word.
- **MAG-193 tracker stage stale:** tracker says Target, live Engine says Contacted.
- **MAG-174/MAG-184/MAG-185/MAG-189 descriptions stale:** still say "no reply yet" after replies landed Nov 22–23.
- **MAG-202 description stale:** still says the price question is pending Haleem's answer; he answered Nov 24, Luckey said yes, sent prices + email.
- **MAG-152 description stale:** ends at the Nov 16 order-flow question, before the shop went live.
- **MAG-125 description stale:** Decatur/The Champion vs the Nov 5 correction to Dacula/Gwinnett Daily Post.
- **MAG-139 description checkboxes stale:** only the window shows as decided; 3 more were decided Nov 12.
- **MAG-92/93 descriptions quote $199/mo + 14-day trial** as the copy to ship — must follow the open offer decision when built.
- **MAG-13 miscount:** listed in one Done spot-check pass but is live Backlog — corrected in §8.
- One verifier's run had failed/timeout tool calls (exit 1, SIGTERM on long Engine reads) — its report was still complete and every close/move claim in it was re-verified by the coordinator against live Linear/Engine state before inclusion (MAG-129 Engine stage Lost confirmed live; MAG-231 test coverage confirmed in code).

---

*Sweep run Nov 30–Dec 1, 2026. Three verifiers (build/redesign, jeweler leads, older/other) + coordinator verification. Report-only: no statuses, descriptions, or comments were changed on Linear in this sweep.*
