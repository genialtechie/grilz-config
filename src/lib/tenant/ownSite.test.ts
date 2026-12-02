import { describe, expect, it } from 'vitest';
import { BUNDLED_OWN_SITE, pickOwnSite } from './ownSite';
import { OWN_SITE_PRICING } from './vvslab';

const fromAdmin = (over: Record<string, unknown> = {}) => ({
  ...BUNDLED_OWN_SITE,
  version: 5,
  config: { ...BUNDLED_OWN_SITE.config, pricing: { ...OWN_SITE_PRICING, base: 250 } },
  ...over,
}) as typeof BUNDLED_OWN_SITE;

describe('VVS Lab own site reads the demo from admin (Dec 2)', () => {
  it('takes what admin published for vvslab', () => {
    const next = pickOwnSite(BUNDLED_OWN_SITE, fromAdmin());
    expect(next.version).toBe(5);
    expect(next.config.pricing.base).toBe(250);
  });
  it('keeps the builder on screen when the server cannot answer', () => {
    expect(pickOwnSite(BUNDLED_OWN_SITE, { state: 'unavailable' })).toBe(BUNDLED_OWN_SITE);
    expect(pickOwnSite(BUNDLED_OWN_SITE, { state: 'not_found' })).toBe(BUNDLED_OWN_SITE);
  });
  it('never pauses or closes the own site from a status', () => {
    expect(pickOwnSite(BUNDLED_OWN_SITE, fromAdmin({ status: 'paused' }))).toBe(BUNDLED_OWN_SITE);
  });
  it('ignores an answer for another shop', () => {
    expect(pickOwnSite(BUNDLED_OWN_SITE, fromAdmin({ slug: 'monty' }))).toBe(BUNDLED_OWN_SITE);
  });
  it('keeps the same object when nothing changed (no re-render)', () => {
    const same = { ...BUNDLED_OWN_SITE };
    expect(pickOwnSite(BUNDLED_OWN_SITE, same)).toBe(BUNDLED_OWN_SITE);
  });
});
