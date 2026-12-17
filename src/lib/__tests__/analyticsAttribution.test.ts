import { describe, expect, it } from 'vitest';
import { inferAttribution, nextVisits, shopperIdFromToken } from '../attribution';

const url = (s: string) => new URL(s);
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

describe('inferAttribution', () => {
  it('reads Instagram from its click id or referrer', () => {
    expect(inferAttribution(url('https://vvslab.io/configurator?fbclid=x'), 'https://l.instagram.com/', 'vvslab.io')).toMatchObject({ campaign_source: 'instagram', campaign_medium: 'social', attribution_type: 'inferred' });
    expect(inferAttribution(url('https://vvslab.io/configurator?igshid=x'), '', 'vvslab.io')).toMatchObject({ campaign_source: 'instagram' });
  });
  it('reads TikTok ads and TikTok referrals', () => {
    expect(inferAttribution(url('https://vvslab.io/?ttclid=1'), '', 'vvslab.io')).toMatchObject({ campaign_source: 'tiktok', campaign_medium: 'paid' });
    expect(inferAttribution(url('https://vvslab.io/'), 'https://www.tiktok.com/', 'vvslab.io')).toMatchObject({ campaign_source: 'tiktok', campaign_medium: 'social' });
  });
  it('treats search and other sites sensibly', () => {
    expect(inferAttribution(url('https://vvslab.io/'), 'https://www.google.com/', 'vvslab.io')).toMatchObject({ campaign_source: 'google', campaign_medium: 'organic' });
    expect(inferAttribution(url('https://vvslab.io/'), 'https://blog.example.com/post', 'vvslab.io')).toMatchObject({ campaign_source: 'blog.example.com', campaign_medium: 'referral' });
  });
  it('ignores our own pages and plain direct visits', () => {
    expect(inferAttribution(url('https://vvslab.io/configurator'), 'https://vvslab.io/', 'vvslab.io')).toBeNull();
    expect(inferAttribution(url('https://vvslab.io/'), '', 'vvslab.io')).toBeNull();
  });
});

describe('nextVisits', () => {
  it('starts at one and counts a new visit after 30 quiet minutes', () => {
    const first = nextVisits(null, 1_000);
    expect(first).toEqual({ count: 1, first_at: 1_000, last_at: 1_000 });
    expect(nextVisits(first, 1_000 + 10 * 60_000).count).toBe(1);
    const later = nextVisits(first, 1_000 + 31 * 60_000);
    expect(later).toEqual({ count: 2, first_at: 1_000, last_at: 1_000 + 31 * 60_000 });
  });
  it('recovers from a broken stored value', () => {
    expect(nextVisits({ count: Number.NaN, first_at: 0, last_at: 0 }, 5).count).toBe(1);
  });
});

describe('shopperIdFromToken', () => {
  it('uses the Firebase user id, never the phone', () => {
    const token = `h.${b64({ user_id: 'AbC123xyz', phone_number: '+14045550199' })}.sig`;
    expect(shopperIdFromToken(token)).toBe('shopper_AbC123xyz');
  });
  it('skips dev tokens and junk', () => {
    expect(shopperIdFromToken('dev:4045550199')).toBeNull();
    expect(shopperIdFromToken('not-a-token')).toBeNull();
    expect(shopperIdFromToken(undefined)).toBeNull();
  });
});
