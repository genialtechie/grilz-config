import { describe, expect, it } from 'vitest';
import { describeChanges } from '../../lib/tenant/diff';
import { parseTenantConfig, type TenantConfig } from '../../lib/tenant/schema';
import { VVSLAB_CONFIG } from '../../lib/tenant/vvslab';
import { toggleOption } from '../toggleOption';

const cfg = (change: (config: TenantConfig) => void = () => undefined) => {
  const config = structuredClone(VVSLAB_CONFIG);
  change(config);
  expect(parseTenantConfig(config).ok).toBe(true);
  return config;
};
const texts = (live: TenantConfig, draft: TenantConfig) => describeChanges(live, draft).map((change) => change.text);

// In the shop dashboard Publish is off while this list is empty, so a
// difference it misses can't be sent live.
describe('describeChanges finds every difference', () => {
  it('names a delivery, returns or warranty answer on its own', () => {
    const draft = cfg((config) => { config.policies = { ...config.policies, warranty: 'Stones are covered for one year.' }; });
    expect(describeChanges(cfg(), draft)).toEqual([{ area: 'Delivery, returns & warranty', text: 'Is there a warranty?' }]);
    expect(texts(draft, cfg())).toEqual(['Is there a warranty?']);
  });

  it('names inscription styles that were added or dropped', () => {
    const live = cfg();
    const [kept, dropped] = live.catalog.inscription.styles;
    const draft = cfg((config) => { config.catalog.inscription.styles = [kept]; });
    expect(texts(live, draft)).toHaveLength(live.catalog.inscription.styles.length - 1);
    expect(texts(live, draft)[0]).toMatch(/^Inscriptions: removed /);
    expect(texts(draft, cfg((config) => { config.catalog.inscription.styles = [kept, dropped]; }))[0]).toMatch(/^Inscriptions: added /);
  });

  it('still counts a difference that has no line of its own', () => {
    expect(describeChanges(cfg(), cfg((config) => { config.leads.sms = ['+15555550100']; }))).toHaveLength(1);
  });

  it('reads a plain and an iced set price of one size in either order as no change', () => {
    const plain = { size: 6, prices: { '10k': 1000 } };
    const iced = { size: 6, type: 'iced' as const, prices: { '10k': 3000 } };
    expect(describeChanges(cfg((config) => { config.pricing.setPrices = [plain, iced]; }), cfg((config) => { config.pricing.setPrices = [iced, plain]; }))).toEqual([]);
  });

  it('reads switching options off and on again as no change', () => {
    const draft = cfg((config) => {
      const styles = config.catalog.inscription.styles;
      config.catalog.inscription.styles = [...styles.slice(1), styles[0]];
      const metal = config.catalog.metals[0];
      toggleOption(config, 'metals', metal, false);
      toggleOption(config, 'metals', metal, true);
      config.pricing.source = 'custom';
    });
    expect(describeChanges(cfg(), draft)).toEqual([]);
  });
});
