import { describe, expect, it, vi } from 'vitest';
import { BUNDLED_OWN_SITE, openingOwnSite, OWN_SITE_SLUG, takeOwnSite } from '../tenant/ownSite';

// Which prices our own builder opens on: a saved design is read against them once, so they should be the real ones.
describe('the own site’s opening config', () => {
  it('is the bundled copy, then the one the page came with, then the visit’s last answer', () => {
    vi.stubGlobal('document', { getElementById: () => null });
    expect(openingOwnSite()).toBe(BUNDLED_OWN_SITE);

    const body = { slug: OWN_SITE_SLUG, kind: 'demo', status: 'live', version: 7, promos: false, config: BUNDLED_OWN_SITE.config };
    vi.stubGlobal('document', { getElementById: () => ({ textContent: JSON.stringify(body) }) });
    expect(openingOwnSite().version).toBe(7);

    takeOwnSite(openingOwnSite(), { ...BUNDLED_OWN_SITE, version: 8 });
    expect(openingOwnSite().version).toBe(8);
    // A failed check later in the visit keeps it.
    takeOwnSite(openingOwnSite(), { state: 'unavailable' });
    expect(openingOwnSite().version).toBe(8);
    vi.unstubAllGlobals();
  });
});
