import { describe, expect, it } from 'vitest';
import { DEFAULT_POLICIES, policyAnswer, policyFaq } from '../tenant/policies';
import { parseTenantConfig } from '../tenant/schema';
import { VVSLAB_CONFIG } from '../tenant/vvslab';

// Delivery, returns and warranty (MAG-211): the answers live in the shop's
// config, the landing FAQ and Your grill read them from here, and a shop
// that hasn't written its own gets the generic answers — never an invented
// timeline or promise.

describe('the shop’s answers', () => {
  it('falls back to the generic answers when the shop wrote none', () => {
    const config = { ...VVSLAB_CONFIG, policies: undefined };
    expect(policyAnswer(config, 'delivery')).toBe(DEFAULT_POLICIES.delivery);
    expect(policyAnswer(config, 'returns')).toBe(DEFAULT_POLICIES.returns);
    expect(policyAnswer(config, 'warranty')).toBe(DEFAULT_POLICIES.warranty);
    expect(policyFaq(config)).toEqual([
      ['How long does delivery take?', DEFAULT_POLICIES.delivery],
      ['Can I return my grillz?', DEFAULT_POLICIES.returns],
      ['Is there a warranty?', DEFAULT_POLICIES.warranty],
    ]);
  });
  it('uses the shop’s own words where it wrote them, generic ones elsewhere', () => {
    const config = { ...VVSLAB_CONFIG, policies: { delivery: 'Ready in two weeks after your fitting.' } };
    expect(policyAnswer(config, 'delivery')).toBe('Ready in two weeks after your fitting.');
    expect(policyAnswer(config, 'returns')).toBe(DEFAULT_POLICIES.returns);
    expect(policyFaq(config)[0]).toEqual(['How long does delivery take?', 'Ready in two weeks after your fitting.']);
  });
  it('treats a blank answer as no answer', () => {
    expect(policyAnswer({ ...VVSLAB_CONFIG, policies: { delivery: '   ' } }, 'delivery')).toBe(DEFAULT_POLICIES.delivery);
  });
  it('the vvslab own-site answers validate and say where the order goes', () => {
    expect(parseTenantConfig(VVSLAB_CONFIG).ok).toBe(true);
    expect(policyAnswer(VVSLAB_CONFIG, 'delivery')).toContain('partner jeweler we pick by hand');
    expect(policyFaq(VVSLAB_CONFIG)).toHaveLength(3);
  });
  it('a config without policies still validates', () => {
    const rest = { ...VVSLAB_CONFIG };
    delete rest.policies;
    expect(parseTenantConfig(rest).ok).toBe(true);
  });
});
