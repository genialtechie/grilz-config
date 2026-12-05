# vvslab

The configurator/builder codebase for custom grillz shops. Production at https://vvslab.magpollo.com.

## Setup

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and fill in the PostHog token/host and `FLUX_API_KEY`. Server-side keys are never prefixed with `VITE_`.

## Test

```bash
npm test
```

Golden tests: tenant pricing, summaries, and prompts must match `src/lib/__tests__/fixtures/golden.json`. Regenerate that file only when a price or prompt change is intended.

## Architecture

- `src/lib/pricing.ts` — price engine, pure functions of a design and a tenant's pricing.
- `src/lib/tenant/schema.ts`, `src/lib/tenant/vvslab.ts` — tenant configs, zod-validated.
- `src/lib/renderSpec.ts`, `api/render.ts`, `server/render.ts` — AI photo render.
- `src/App.tsx` — routes, including `/dashboard` (shop owners) and `/admin` (platform admin).

## AI photo render

The review step turns the 3D preview into a studio photo with FLUX.2 pro. The browser sends a structured design only; the prompt is built on the server (`src/lib/renderSpec.ts`), so the endpoint can't generate arbitrary images. Mixed designs, fangs, and inscriptions get masked section edits (`planMasks`) blended back through 3D masks.

Cost guards: 3 renders per visitor (`MAX_RENDERS_PER_VISITOR`), a daily generation budget, and a `paused` state when credits or the budget run out.

## Invariants

- AI design + instant quote only. No STL or production file export.
- Pricing is pure functions of a design and a tenant's pricing.
- `parseRenderSpec` rejects options a shop does not sell.

## Analytics

Events: `commerce_landing_viewed`, `sample_configurator_cta_clicked`, `sample_configurator_opened`, `sample_design_started`, `sample_design_reviewed`, `sample_configuration_completed`, `sample_lead_submitted`, `sample_render_started` / `completed` / `failed`, `sample_step_viewed`, `sample_deposit_clicked`, `contact_clicked`.

Exclude a browser from tracking (sets a local flag; the parameter is stripped from the URL immediately): `https://vvslab.magpollo.com/?mp_internal=1` to exclude, `?mp_internal=0` to restore.
