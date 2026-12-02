import type { TenantConfig } from '../lib/tenant/schema.js';
import { VVSLAB_CONFIG } from '../lib/tenant/vvslab.js';

// Starting points for a new shop. The prices are the VVS Lab starting prices
// (pricing.source 'default'), which the shop replaces with its own through the
// three quick questions (MAG-90) or the full editor; every shop starts with no
// deposit until Stripe (Stage 5) or a link.

const base = (name: string): TenantConfig => ({
  ...structuredClone(VVSLAB_CONFIG),
  // Charms are one-of-one work: a new shop turns them on itself (Shop editor, Catalog), not by default.
  catalog: { ...structuredClone(VVSLAB_CONFIG.catalog), charms: { enabled: false, ids: structuredClone(VVSLAB_CONFIG.catalog.charms?.ids ?? ['crown']) } },
  pricing: { ...structuredClone(VVSLAB_CONFIG.pricing), source: 'default' },
  brand: { name, accent: '#C9A45C', fontPair: 'modern-sans', poweredBy: true },
  deposit: { mode: 'none', rule: { type: 'fixed', amount: 100 } },
  leads: { email: [], sms: [] },
  ai: { monthlyGenerations: 300 },
  // The vvslab delivery answer is the own site's (a partner jeweler picked by
  // hand): a new shop writes its own, and until then gets the generic answers.
  policies: undefined,
});

export const TEMPLATES: { id: string; label: string; detail: string; build: (name: string) => TenantConfig }[] = [
  { id: 'full', label: 'Full catalog', detail: 'Every metal, style, stone and extra', build: base },
  {
    id: 'gold',
    label: 'Gold only',
    detail: 'Yellow and white gold, plain and iced, no photo grillz',
    build: (name) => {
      const config = base(name);
      config.catalog = {
        ...config.catalog,
        metals: ['yellow', 'white'],
        karats: ['10k', '14k'],
        types: ['plain', 'iced'],
        styles: ['solid', 'diamond-cut'],
        settings: ['honeycomb'],
        stones: ['moissanite'],
        inscription: { enabled: false, styles: ['cut'] },
        vision: false,
        molds: ['kit', 'store'],
      };
      return config;
    },
  },
];

/** A fallback price when an option is switched on, taken from the VVS Lab sample prices. */
export const SAMPLE_PRICING = VVSLAB_CONFIG.pricing;
