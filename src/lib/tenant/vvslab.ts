import type { TenantConfig } from './schema.js';

/** Tenant zero: the public VVS Lab demo. Its prices are copied from the most
 * expensive live shop, Mr Frost Jewelry & Co. (MAG-234, Dec 2, 2026 — live v4
 * config from https://vvslab.magpollo.com/api/tenant/mr-frost-jewelry-and-co,
 * compared against Luckey v5, Slum Goddess v3 and Nate&Co v2 on 22 standard
 * builds through lib/pricing: Frost is the most expensive on most of them,
 * but Luckey beats it on set-size iced-moissanite builds (12 teeth: $2,500
 * vs $2,450) and some iced-lab sets (16 teeth: $5,700 vs $5,610). Copying
 * Frost wholesale is still the MAG-234 call — one real shop's config, not a
 * per-build hybrid. The deposit is NOT Frost's: Frost takes deposits by Cash
 * App link, which would send the demo's deposits to Frost — the demo keeps
 * its own stripe rule below. */
export const VVSLAB_CONFIG: TenantConfig = {
  schemaVersion: 1,
  // Keeps the builder's existing look: Magpollo red accent, Inter throughout.
  brand: { name: 'VVS Lab', logo: '/assets/vvs/logo-mark.png', accent: '#CE4257', fontPair: 'modern-sans', instagram: 'vvslab.ai', poweredBy: false },
  catalog: {
    metals: ['yellow', 'white', 'rose', 'silver', 'platinum'],
    karats: ['10k', '14k', '18k'],
    types: ['plain', 'iced', 'photo'],
    styles: ['solid', 'open-face', 'diamond-cut', 'diamond-dust', 'engraving', 'opals'],
    settings: ['honeycomb', 'mosaic', 'prong'],
    stones: ['moissanite', 'lab', 'natural'],
    cuts: ['deep', 'permanent'],
    molds: ['kit', 'own'],   // VVS Lab's own site: orders go to a partner jeweler picked by hand (owner, Nov 24), so no in-store fitting
    fangs: true,
    inscription: { enabled: true, styles: ['cut', 'iced', 'engraved'] },
    vision: true,
    // Every charm, quoted by the shop (no charm prices below), as the Creator Lab showed them.
    charms: { enabled: true, ids: ['crest', 'emblem', 'winged-heart', 'crown', 'hat', 'broom', 'owl', 'ruby-potion', 'emerald-potion', 'sapphire'] },
  },
  pricing: {
    currency: 'USD',
    source: 'custom',
    display: 'from',
    base: 200,
    metalPerTooth: { yellow: 150, white: 150, rose: 150, silver: 85, platinum: 315 },
    karatMultiplier: { '10k': 1, '14k': 1.4, '18k': 1.85, '22k': 2.3 },
    stylePerTooth: { solid: 0, 'open-face': 80, 'diamond-cut': 40, 'diamond-dust': 120, engraving: 45, opals: 150 },
    stonePerTooth: { moissanite: 0, lab: 160, natural: 950 },
    settingPerTooth: { honeycomb: 0, mosaic: 1950, prong: 0 },
    extras: { fangs: 220, permanent: 180, photo: 450 },
    icedPerTooth: {
      lab: { '10k': 310, '14k': 370, '18k': 438, silver: 245, platinum: 475 },
      natural: { '10k': 1100, '14k': 1160, '18k': 1228, silver: 1035, platinum: 1265 },
      moissanite: { '10k': 150, '14k': 210, '18k': 278, silver: 85, platinum: 315 },
    },
    fangsPer: 'fang',
    inscription: { cut: 175, iced: 150, engraved: 150 },
    minimumOrder: 0,
    molds: { kit: 200, own: 200 },
    cuts: { deep: { amount: 250, per: 'order' }, permanent: { amount: 180, per: 'order' } },
  },
  // The demo shows the deposit step but charges nothing (the tenant registry marks it as a demo).
  // Deliberately NOT Frost's deposit (MAG-234): Frost takes deposits by Cash App link
  // (https://cash.app/$dref0rtune1804) — copying it would send the demo's deposits to Frost.
  deposit: { mode: 'stripe', rule: { type: 'percent', value: 25, min: 100, roundTo: 10 } },
  leads: { email: [], sms: [] },
  ai: { monthlyGenerations: 1000 },
  // MAG-211: the own site's answers to the shoppers' questions. Delivery goes
  // to a partner jeweler picked by hand (owner, Nov 24); returns and warranty
  // fall back to the platform's generic answers (see lib/tenant/policies.ts).
  // These words still need the owner's sign-off (see the MAG-211 PR).
  policies: {
    delivery: 'Your grill is made to order by a partner jeweler we pick by hand, after your fitting. We confirm how long yours takes when you send your design.',
  },
  // MAG-212: the demo runs the new builder. New signups inherit it because
  // the signup templates clone this config — once the Opus re-review has
  // passed parity, not before. Existing shops default to v1 in the schema.
  builderVersion: 'v2',
};

/**
 * VVS Lab's own-site prices (MAG-234): Mr Frost Jewelry & Co. (live v4), owner's pick Dec 2.
 * Used wherever the own site is served: the landing page and /configurator (the app's
 * default tenant, no fetch), the server's bundled fallback, and the published database
 * config (/b/vvslab) carries the same prices.
 * VVSLAB_CONFIG.pricing stays the sample prices: new shops start from them and
 * the pricing tests are worked out on them.
 */
export const OWN_SITE_PRICING: TenantConfig['pricing'] = {
  currency: 'USD',
  source: 'custom',
  display: 'from',
  base: 200,
  metalPerTooth: { yellow: 150, white: 150, rose: 150, silver: 85, platinum: 315 },
  karatMultiplier: { '10k': 1, '14k': 1.4, '18k': 1.85, '22k': 2.3 },
  stylePerTooth: { solid: 0, 'open-face': 80, 'diamond-cut': 40, 'diamond-dust': 120, engraving: 45, opals: 150 },
  stonePerTooth: { moissanite: 0, lab: 160, natural: 950 },
  // Mosaic is $25, the top of what other live shops charge: Frost's $1,950 looks like a typo (owner, Dec 2).
  settingPerTooth: { honeycomb: 0, mosaic: 25, prong: 0 },
  extras: { fangs: 220, permanent: 180, photo: 450 },
  icedPerTooth: {
    lab: { '10k': 310, '14k': 370, '18k': 438, silver: 245, platinum: 475 },
    natural: { '10k': 1100, '14k': 1160, '18k': 1228, silver: 1035, platinum: 1265 },
    moissanite: { '10k': 150, '14k': 210, '18k': 278, silver: 85, platinum: 315 },
  },
  fangsPer: 'fang',
  inscription: { cut: 175, iced: 150, engraved: 150 },
  minimumOrder: 0,
  molds: { kit: 200, own: 200 },
  cuts: { deep: { amount: 250, per: 'order' }, permanent: { amount: 180, per: 'order' } },
  gradePerTooth: { 'grown-vvs': 250, 'natural-si-vs': 450, 'natural-vs1': 650 },
};

/** The demo as VVS Lab's own site serves it: the demo config with the own-site prices. */
export const OWN_SITE_CONFIG: TenantConfig = { ...VVSLAB_CONFIG, pricing: OWN_SITE_PRICING };
