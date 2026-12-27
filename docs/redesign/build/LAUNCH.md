# Launch checklist: the new VVS Lab (from Nov 24)

The plan the owner approved: everything switches at once, **but nothing touches the live site until the owner
says "go live"**. Sign-up, the dashboard and the older emails launch as they are and get restyled right after.
Orders on VVS Lab's own site go to a partner jeweler.

Status key: [x] done · [ ] to do · (owner) = only the owner can do it.

## 1. Branch up to date with the live site
- [x] `main` merged into `redesign` (custom domains at "/", iced + opals). Build, lint, 397 tests pass.
- [x] Iced + opals work in the new builder (launch-prep track, `launch-prep.md`).
- [x] Dashboard shows "Phone verified"; request emails and summaries include charms and both lines of letters.
- [x] Old share links and saved designs open in the new builder (test).
- [x] The builder works inside shops' website embeds (`public/embed.js`).
- [x] Custom domains open the shop's builder at "/".

## 2. Owner inputs
- [x] Partner jeweler: none fixed; VVS Lab gets the orders and picks a partner by hand. Own site offers mold kit by
      mail and own mold or scan (no in store). "VVS Lab will text you" stays.
- [ ] (owner) Own-site prices = the most expensive live shop: run the query below in Supabase → SQL editor and send
      the result; Claude compares shops on standard builds with `lib/pricing` and copies the highest into
      `src/lib/tenant/vvslab.ts`.
      `select t.slug, c.config->'pricing' as pricing, c.config->'catalog' as catalog from public.tenants t join
      public.tenant_configs c on c.tenant_id = t.id and c.version = t.published_version where t.status = 'live' order by t.slug;`
- [ ] (owner, can come after launch) Delivery time, returns, warranty answers for the shoppers' questions.

## 3. Services (owner, step by step)
**Firebase (phone codes; about $7 per 1,000 sign-ups).** Without it, sending a design fails on the live site.
1. console.firebase.google.com → Add project (e.g. "vvs-lab"). Analytics not needed.
2. Build → Authentication → Get started → Sign-in method → Phone → Enable.
3. Authentication → Settings → Authorized domains → add `vvslab.magpollo.com`, the Vercel preview domain
   (`new.vvslab.magpollo.com`), and each shop's custom domain. Every new shop custom domain must be added
   here too, before that shop launches — phone sign-in fails on a domain that isn't listed.
4. Authentication → Settings → SMS region policy → Allow only → United States.
5. Project settings → General → Your apps → Add app → Web. Copy `apiKey`, `authDomain`, `projectId`, `appId`
   (`projectId` goes in two rows below).
6. Do NOT generate a service account key: `FIREBASE_PROJECT_ID` alone is enough for the server
   (`server/phoneAuth.ts` verifies the token against Google's public keys with jose; firebase-admin isn't
   used). If a `FIREBASE_SERVICE_ACCOUNT` JSON is already set somewhere it still works — just don't create a
   new one. Creating service account keys is blocked under the magpollo.com org policy anyway (confirm in
   the Google Cloud console if unsure).

**Vercel → Project → Settings → Environment Variables** (Production and Preview):
| Name | Value |
|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` from step 5 |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `VITE_FIREBASE_APP_ID` | `appId` |
| `FIREBASE_PROJECT_ID` | `projectId` from step 5 — same value as `VITE_FIREBASE_PROJECT_ID` (server-side; the server reads this one, the browser reads the `VITE_` one) |
| `PHONE_HASH_SECRET` | any long random text (keeps phone numbers hashed when counting free AI builds) |
`OPENAI_API_KEY` is already set (studio photos). Required: `OPENAI_DESCRIBE_MODEL` (the model id; without it "Describe it" is off). Optional: `DESCRIBE_DAILY_LIMIT` (600).
After adding the vars, redeploy the preview (Vercel → Deployments → latest `redesign` → ⋯ → Redeploy):
`VITE_` keys are baked in at build time, so a deployment built before the keys were added can't text codes
(this happened Nov 27 — see `LOG.md`).
Never set `ALLOW_DEV_PHONE` on Production (the server ignores it there anyway).

**Database (Supabase).** Nothing applies migrations automatically. In the Supabase dashboard → SQL editor, run
`supabase/migrations/20261117000001_phone_and_describe.sql`, then `supabase/tests/isolation.sql`. Safe to do
before launch: the live code ignores the new column and table.

**Vercel.** Confirm Settings → Git → Production Branch is `main`. Functions stay at 12 of 12 (nothing added).

## 4. Full test on the preview link (before "go live")
Vercel → Deployments → branch `redesign` → latest deployment built *after* the vars in §3 were added. On a real phone and a computer:
- [ ] Landing page `/`: words, moving strip, hero grill, questions, links (Sign in, Start free, Design your grillz).
- [ ] A shop link `/b/<shop>`, one custom-domain shop at "/", one website embed.
- [ ] Build: starting build, drag the panel, Select teeth + tap teeth, Undo, quick question, iced + opal,
      a charm (+ quote on Done), letters on both rows.
- [ ] Describe it with words, and with a picture; the closest-match note; the 3 free builds count.
- [ ] Done → Your grill → real text code → Sent → studio photo develops → deposit (a test shop in Stripe test
      mode) → "Order started".
- [ ] The shop gets the request email; the lead shows in the dashboard with "Phone verified".
- [ ] An old share link from the live site opens the same design.
- [ ] GitHub CI green on the latest `redesign` commit (checks + database job).

## 5. Go live (only when the owner says "go live")
1. Open a pull request `redesign` → `main`; CI must be green.
2. Owner merges it (or tells Claude to). Vercel deploys production from `main`.
3. Straight away: open vvslab.magpollo.com, two shop links, one custom domain, and send one real test design.
4. If anything is wrong: Vercel → Deployments → the previous production deployment → **Instant Rollback**, then
   revert the merge on GitHub so `main` matches (see `docs/runbooks/incident.md`). The old builder is still in
   the code (`src/components/Configurator.tsx`) if a quick switch-back of the builder alone is needed.

## 6. Right after launch
Restyle shop sign-up, the dashboard and sign-in, and the welcome / trial / win-back / announcement emails
(removing Karat), screen by screen with the owner as usual.
