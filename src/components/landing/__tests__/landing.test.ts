import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OWN_SITE_CONFIG } from '../../../lib/tenant/vvslab';
import { buildTenant } from '../../../lib/tenant/tenant';
import { price, shopBuilds } from '../../creator/model';
import { showcaseBuilds } from '../showcase';
import { HOME_TITLE } from '../titles';

describe('the front door', () => {
  it('quotes the price the builder’s own card shows for the same build', () => {
    const shop = buildTenant('vvslab', OWN_SITE_CONFIG, true);
    const cards = new Map(shopBuilds(shop).map((build) => [build.id, `from $${price(shop, build.design).total.toLocaleString('en-US')}`]));
    const shown = showcaseBuilds(shop);
    expect(shown).toHaveLength(5);
    for (const build of shown) expect(build.caption.split(' · ').pop(), build.id).toBe(cards.get(build.id));
  });

  it('sets the tab title the page arrives with', () => {
    expect(readFileSync('index.html', 'utf8')).toContain(`<title>${HOME_TITLE}</title>`);
  });
});
