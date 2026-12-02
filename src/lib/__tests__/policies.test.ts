import { describe, expect, it } from 'vitest';
import { commitPolicyText, setPolicyText } from '../tenant/policies';

describe('policy textareas', () => {
  it('keeps spaces between words while typing', () => {
    let policies = setPolicyText(undefined, 'delivery', 'Ships');
    policies = setPolicyText(policies, 'delivery', 'Ships ');
    policies = setPolicyText(policies, 'delivery', 'Ships ');
    policies = setPolicyText(policies, 'delivery', 'Ships in two');
    policies = setPolicyText(policies, 'delivery', 'Ships in two ');
    expect(policies?.delivery).toBe('Ships in two ');
  });

  it('keeps a lone space while typing, so the next letter lands after it', () => {
    const policies = setPolicyText(undefined, 'returns', ' ');
    expect(policies?.returns).toBe(' ');
  });

  it('trims on blur and stores the trimmed text', () => {
    const policies = commitPolicyText({ delivery: '  Two weeks  ' }, 'delivery');
    expect(policies?.delivery).toBe('Two weeks');
  });

  it('turns a blank answer into undefined on blur, and drops the whole policies object when all are blank', () => {
    expect(commitPolicyText({ delivery: '   ' }, 'delivery')).toBeUndefined();
    expect(commitPolicyText({ delivery: 'Two weeks', returns: '  ' }, 'returns')).toEqual({ delivery: 'Two weeks', returns: undefined });
  });

  it('clears the object when the last non-empty answer is erased', () => {
    expect(setPolicyText({ delivery: 'x' }, 'delivery', '')).toBeUndefined();
  });
});
