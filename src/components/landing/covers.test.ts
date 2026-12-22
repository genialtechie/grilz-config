import { describe, expect, it } from 'vitest';
import { covers } from './covers';

describe('what one set covers', () => {
  it('counts whole months, and says so when a set does not cover one', () => {
    expect(covers(400)).toBe('One set covers 2 months.');
    expect(covers(149)).toBe('One set covers 1 month.');
    expect(covers(100)).toBe('You’d need 2 sets a month to cover it.');
    expect(covers(0)).toBe('Put in what you make on a set.');
  });
});
