# vvslab — AI design and instant quoting for custom grillz

vvslab is Magpollo's production platform for custom grillz jewelers: a
customer designs a grill on a jeweler's own branded shop and sees the price
live, then it comes to the jeweler as an order. AI design and instant quote
only — no STL or production file export; the jeweler's making process stays
theirs.

Live at <https://vvslab.magpollo.com>. This repo is the application behind
it: the landing page, the builders, shop pages, the admin and shop-owner
dashboards, and the pricing and render servers.

## Shops (multi-tenant)

Every jeweler gets their own branded shop — a **tenant config**
(`src/lib/tenant/schema.ts`, validated with zod): brand, which options it
sells, its prices, its deposit rule, lead routes and AI allowance. Shops live
at `vvslab.magpollo.com/b/<slug>` and can connect their own domain. Live
shops include Mr Frost Jewelry & Co., Slum Goddess Grillz, LuckeytheJeweler,
Weezy Wit Da Drip and Kold Bidness Grillz.

The option catalog itself (ids, labels, images, AI prompt text) stays
platform-owned in `src/lib/renderSpec.ts`; a shop only chooses and prices
options.

- `src/lib/pricing.ts` is the price engine: pure functions of a design and a
  tenant's pricing, shared by the builder and the server. It also supports
  whole-set prices (`pricing.setPrices`, max 4 tiers).
- `src/lib/tenant/vvslab.ts` is the platform's own shop config (tenant zero).
  Its prices are the site's published prices.
- The builder reads the tenant through `useTenant()`; `parseRenderSpec(spec, catalog)`
  rejects options a shop does not sell.
- `npm test` runs the golden tests: tenant zero must price, summarize and prompt
  20 sample designs exactly as before (`src/lib/__tests__/fixtures/golden.json`).
  Regenerate that file only when a price or prompt change is intended.

## Builder versions

Two builders, flipped per shop — never all at once:

- v2 (`CreatorApp`) is production as of Dec 2, 2026. New shops get v2.
- v1 (`Configurator`) is still available. Shops flip versions themselves, and
  an admin can flip for them. A shop that switches gets a 30-day switch-back
  window.

## Ordering flow

- A shop's customers design on the shop page and see the price live; the
  order comes to the jeweler through the shop's lead routes.
- Stripe checkout, with deposits per the shop's deposit rule.
- Claim links: a jeweler whose shop was built for them claims it by email
  link and gets a 30-day trial (`CLAIM_TRIAL_DAYS` in `src/lib/trial.ts`).
  Owner invites work the same way.
- Shop owners sign in at `/dashboard`; platform admin is at `/admin`.

## Stack

Vite + React + TypeScript, Three.js 3D preview, Vercel (hosting + serverless
functions), Supabase, Firebase (auth / phone sign-in), Stripe, PostHog,
FLUX (Black Forest Labs) for AI photo renders.

## Development

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and provide the PostHog project token and
host. Local development traffic is excluded from PostHog automatically.

## AI photo render

The review step ("Your photo") turns the 3D preview into a studio photo with
FLUX.2 pro (Black Forest Labs). The customer leaves their name and Instagram or
phone first; the render starts in the background as soon as they click into the
form, so the photo is usually ready when they submit.

- `api/render.ts` is the Vercel function; `server/render.ts` holds the logic and
  also serves `/api/render` during `npm run dev`.
- The browser sends a structured design only. The prompt is built on the server
  (`src/lib/renderSpec.ts`), so the endpoint can't generate arbitrary images.
- Set `FLUX_API_KEY` in Vercel (Production and Preview) and in `.env.local` for
  local work. Never prefix it with `VITE_`.
- Pipeline: one FLUX.2 [pro] render, then (for mixed designs, fangs, letters or
  bare rows) zoomed section edits blended back through 3D masks. A simple design
  is 1 generation; a complex one up to 11 (roughly $0.07 each).
- Cost guards: renders start only when the lead form is sent, 3 per visitor
  (failed ones are refunded), a best-effort per-IP throttle, a BFL balance check
  before each render, and a daily budget in generations (`RENDER_DAILY_GENERATIONS`,
  default 45, about $3/day). The budget is shared across instances only when
  Upstash Redis is set (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`);
  without it each instance counts on its own.
- When credits run out or the budget is spent, the API answers `code: "paused"`
  and the builder shows the 3D preview with a friendly note instead of an error.
  Also add a Vercel Firewall rate-limit rule on `/api/render` (e.g. 5 per 10
  minutes per IP) and keep auto top-up off in the BFL account.
- Option photo cards live in `public/assets/options/grillz/` (generated once
  with FLUX; regenerate with the same seed and framing to keep the set matched).

Mixed designs (e.g. 1 iced tooth in a plain set) get masked edits: the client
captures a black-and-white mask of each tooth group that differs from the
majority (same camera and crop as the preview), and the server repaints each
group with `flux-pro-1.0-fill` after the main render. Uniform designs skip
this. Each extra group adds about $0.05 and 15–20s; at most 3 groups, and
`api/render.ts` has `maxDuration: 120`.

Fangs and inscriptions also use masked edits, so they land on the right
teeth: fangs repaint the two upper canines with the mask stretched downward
(room for the point), and an inscription ("Initials or text" in Make it
yours, up to 6 characters, tooth picked on the model) writes the text on that
one tooth. Explicit extras win the 3 edit slots first; execution order is
mixed groups, then fangs, then the inscription. The server only accepts masks
that match the plan it computes itself (`planMasks` in renderSpec.ts).

Lead events: `sample_lead_submitted` (contact + full design),
`sample_render_started|completed|failed`, `sample_step_viewed`,
`sample_deposit_clicked`.

## Campaign analytics

The application records this conversion path:

1. `commerce_landing_viewed`
2. `sample_configurator_cta_clicked`
3. `sample_configurator_opened`
4. `sample_design_started`
5. `sample_design_reviewed`
6. `sample_configuration_completed`

`contact_clicked` is a separate intent event because a visitor can contact
MagPollo from the landing page without completing the configurator.

All new external events include `analytics_version=commerce_v2`,
`traffic_type=external`, first-session campaign attribution, and the landing
path. Use those two fixed properties to keep new reports separate from the old
mixed traffic.

All events also carry `offer=jeweler_builder`. The PostHog project and the
"Jeweler sprint" dashboard can be (re)created with `scripts/setup_posthog.py`.

Use standard UTM parameters on outbound links. Keep values descriptive but do
not include a person's name, email address, or other personal information.

```text
https://commerce.magpollo.com/?utm_source=outbound&utm_medium=email&utm_campaign=commerce_jewelry&utm_content=kinn
```

Recommended conventions:

- `utm_source`: `outbound`, `linkedin`, `atv`, or the referring partner
- `utm_medium`: `email`, `dm`, `event`, or `referral`
- `utm_campaign`: the stable offer or campaign name, such as `commerce_jewelry`
- `utm_content`: a company or message-variant slug, never personal data

## Excluding internal traffic

Open this URL once in every MagPollo browser used to review the live site:

```text
https://commerce.magpollo.com/?mp_internal=1
```

The setting remains in that browser and events are dropped before they are sent
to PostHog. The control parameter is removed from the visible URL immediately.

To restore normal tracking in a browser:

```text
https://commerce.magpollo.com/?mp_internal=0
```
