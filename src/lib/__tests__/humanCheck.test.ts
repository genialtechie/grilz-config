import { describe, expect, it } from 'vitest';
import { HUMAN_CHECK_ORIGIN, humanCheckFrameSrc, needsHumanCheckFrame, readHumanCheckMessage } from '../humanCheck';

// MAG-242: the parent page takes the token only from the check page on vvslab.io.
describe('the check page message', () => {
  const good = { type: 'vvs-human-check', token: 'token-long-enough-1234' };

  it('takes the token from our check page', () => {
    expect(readHumanCheckMessage(HUMAN_CHECK_ORIGIN, good)).toEqual({ token: 'token-long-enough-1234' });
  });

  it('takes an expired token as null, so the form knows to ask again', () => {
    expect(readHumanCheckMessage(HUMAN_CHECK_ORIGIN, { type: 'vvs-human-check', token: null })).toEqual({ token: null });
  });

  it('ignores any other origin, even one with the right message', () => {
    expect(readHumanCheckMessage('https://evil.com', good)).toBeUndefined();
    expect(readHumanCheckMessage('https://vvslab.io.evil.com', good)).toBeUndefined();
  });

  it('ignores other message types and malformed data', () => {
    expect(readHumanCheckMessage(HUMAN_CHECK_ORIGIN, { ...good, type: 'other' })).toBeUndefined();
    expect(readHumanCheckMessage(HUMAN_CHECK_ORIGIN, 'vvs-human-check')).toBeUndefined();
    expect(readHumanCheckMessage(HUMAN_CHECK_ORIGIN, null)).toBeUndefined();
    expect(readHumanCheckMessage(HUMAN_CHECK_ORIGIN, { type: 'vvs-human-check', token: 'short' })).toBeUndefined();
    expect(readHumanCheckMessage(HUMAN_CHECK_ORIGIN, { type: 'vvs-human-check', token: 42 })).toBeUndefined();
  });

  it('points the iframe at the check page with the parent origin encoded', () => {
    expect(humanCheckFrameSrc('https://build.goldcheck.com')).toBe('https://vvslab.io/human-check?origin=https%3A%2F%2Fbuild.goldcheck.com');
  });

  it('uses the frame only off our own hosts', () => {
    expect(needsHumanCheckFrame('build.goldcheck.com')).toBe(true);
    expect(needsHumanCheckFrame('vvslab.io')).toBe(false);
    expect(needsHumanCheckFrame('vvslab.magpollo.com')).toBe(false);
    expect(needsHumanCheckFrame('localhost:5173')).toBe(false);
  });
});
