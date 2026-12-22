import { offerPricedCharms, type TenantConfig } from './schema.js';

/** Tenant zero: the public VVS Lab demo. Its prices are the sample prices shown on the site. */
export const VVSLAB_CONFIG: TenantConfig = {
  schemaVersion: 1,
  // Keeps the builder's existing look: Magpollo red accent, Inter throughout.
  brand: { name: 'VVS Lab', logo: '/assets/vvs/logo-mark.png', accent: '#CE4257', fontPair: 'modern-sans', instagram: 'vvslab.io', poweredBy: false },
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
    // Every charm. Shops only offer the ones they price (offerPricedCharms in schema.ts); the own site has none priced yet.
    charms: { enabled: true, ids: ['crest', 'emblem', 'winged-heart', 'crown', 'hat', 'broom', 'owl', 'ruby-potion', 'emerald-potion', 'sapphire'] },
  },
  pricing: {
    currency: 'USD',
    display: 'exact',
    base: 200,
    metalPerTooth: { yellow: 150, white: 150, rose: 150, silver: 85, platinum: 320 },
    karatMultiplier: { '10k': 1, '14k': 1.4, '18k': 1.85, '22k': 2.3 },
    stylePerTooth: { solid: 0, 'open-face': 40, 'diamond-cut': 35, 'diamond-dust': 30, engraving: 45, opals: 90 },
    stonePerTooth: { moissanite: 75, lab: 160, natural: 320 },
    settingPerTooth: { honeycomb: 0, mosaic: 25, prong: 0 },
    extras: { fangs: 150, permanent: 100, photo: 250 },
    inscription: { cut: 75, iced: 150, engraved: 50 },
    minimumOrder: 0,
  },
  // The demo shows the deposit step but charges nothing (the tenant registry marks it as a demo).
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
  // Coloured stones (Dec 22), on top of the tooth's stone price. Sapphires and emeralds: a whole tooth costs what
  // lab diamonds add over moissanite here ($310 against $150 in 10K); one centre stone is a bit under half of that.
  // Rubies match a live jeweler (owner, Dec 22): $222 all in for a whole 10K ruby tooth, so $72 over the $150 iced
  // tooth. She gave no price for one centre ruby: it keeps the same share of the whole-tooth price.
  // Tooth designs (Dec 22, owner): what Vault Nine charges, the one live shop selling them. A whole 3D heart is heart + 3d.
  extraPerTooth: { cross: 40, star: 35, heart: 35, '3d': 50 },
  gemPerTooth: { ruby: { centre: 35, full: 72 }, sapphire: { centre: 75, full: 160 }, emerald: { centre: 75, full: 160 } },
  gradePerTooth: { 'grown-vvs': 250, 'natural-si-vs': 450, 'natural-vs1': 650 },
};

/** The demo as VVS Lab's own site serves it: the demo config with the own-site prices. */
export const OWN_SITE_CONFIG: TenantConfig = { ...VVSLAB_CONFIG, catalog: { ...offerPricedCharms(VVSLAB_CONFIG.catalog, OWN_SITE_PRICING), gems: ['ruby', 'sapphire', 'emerald'], extras: ['cross', 'star', 'heart', '3d'] }, pricing: OWN_SITE_PRICING };
