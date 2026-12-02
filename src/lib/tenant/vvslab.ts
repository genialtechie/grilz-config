import type { TenantConfig } from './schema.js';

/** Tenant zero: the public VVS Lab demo. Its prices are the sample prices shown on the site. */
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
  // MAG-212: the demo runs the new builder. New signups inherit it because
  // the signup templates clone this config — once the Opus re-review has
  // passed parity, not before. Existing shops default to v1 in the schema.
  builderVersion: 'v2',
};

/**
 * VVS Lab's own-site prices (MAG-234, Dec 2): the most expensive live shop, so the
 * demo never undercuts a jeweler. Monty (loafboymonty, v2) had the highest total
 * across six standard builds (6 top 10K, 6x6 10K, 6 top 14K, 8 iced 10K, 6 silver,
 * 6 silver iced) among the real live shops. Used wherever the own site is served:
 * the landing page and /configurator (the app's default tenant, no fetch), the
 * server's bundled fallback, and the published database config (/b/vvslab) carries
 * the same prices.
 * VVSLAB_CONFIG.pricing stays the sample prices: new shops start from them and
 * the pricing tests are worked out on them.
 */
export const OWN_SITE_PRICING: TenantConfig['pricing'] = {
  currency: 'USD',
  display: 'exact',
  base: 200,
  metalPerTooth: { yellow: 200, white: 200, rose: 200, silver: 115, platinum: 420 },
  karatMultiplier: { '10k': 1, '14k': 1.4, '18k': 1.85, '22k': 2.3 },
  stylePerTooth: { solid: 0, 'open-face': 55, 'diamond-cut': 50, 'diamond-dust': 50, engraving: 60, opals: 120 },
  stonePerTooth: { moissanite: 75, lab: 160, natural: 325 },
  settingPerTooth: { honeycomb: 0, mosaic: 25, prong: 0 },
  extras: { fangs: 200, permanent: 100, photo: 250 },
  inscription: { cut: 75, iced: 150, engraved: 50 },
  minimumOrder: 0,
};

/** The demo as VVS Lab's own site serves it: the demo config with the own-site prices. */
export const OWN_SITE_CONFIG: TenantConfig = { ...VVSLAB_CONFIG, pricing: OWN_SITE_PRICING };
