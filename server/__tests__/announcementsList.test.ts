import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ANNOUNCEMENTS, runAnnouncements, type Announcement } from '../announcements';

// MAG-245: audience 'list' sends to exactly its named addresses. Never to everyone, never to the testers.
const { sent, optedOut, ownerLookups } = vi.hoisted(() => ({
  sent: [] as string[],
  optedOut: new Set<string>(),
  ownerLookups: { count: 0 },
}));

vi.mock('../marketing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../marketing')>();
  return {
    ...actual,
    // Opt-outs are checked inside sendMarketingEmail; this fake answers as it does for an opted-out address.
    sendMarketingEmail: vi.fn(async (send: { to: string }) => {
      if (optedOut.has(send.to)) return 'opted_out';
      sent.push(send.to);
      return 'sent';
    }),
    ownerEmail: vi.fn(async () => {
      ownerLookups.count += 1;
      return 'owner@shop.test';
    }),
  };
});

const env = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_SERVICE_ROLE_KEY: 'key',
  ANNOUNCE_TEST_TO: 'tester@vvs.test',
  PUBLIC_ORIGIN: 'https://vvslab.io',
};
const NOW = Date.parse('2026-12-15T00:00:00Z');
const listItem = (to: string[]): Announcement => ({
  id: 'list-test',
  sendAt: '2026-12-14T00:00:00Z',
  audience: 'list',
  to,
  subject: 's',
  preheader: 'p',
  from: 'founder',
  paragraphs: ['hey,'],
  cta: { label: 'Open', path: '/' },
});

beforeEach(() => {
  sent.length = 0;
  optedOut.clear();
  ownerLookups.count = 0;
});

describe('announcement audience: list', () => {
  it('sends only to the named addresses, lower-cased and each once', async () => {
    const run = await runAnnouncements(env, { now: NOW, list: [listItem(['Ann@Shop.test', ' ann@shop.test ', 'bo@shop.test', ''])], paceMs: 0 });
    expect(sent.sort()).toEqual(['ann@shop.test', 'bo@shop.test']);
    expect(run.results.sent).toBe(2);
  });

  it('never falls through to every shop owner or to the testers', async () => {
    await runAnnouncements(env, { now: NOW, list: [listItem(['ann@shop.test'])], paceMs: 0 });
    expect(ownerLookups.count).toBe(0);
    expect(sent).not.toContain('tester@vvs.test');
  });

  it('sends to nobody when the list is empty, and never falls through', async () => {
    const run = await runAnnouncements(env, { now: NOW, list: [listItem([])], paceMs: 0 });
    expect(sent).toEqual([]);
    expect(ownerLookups.count).toBe(0);
    expect(run.recipients).toBe(0);
  });

  it('skips people who opted out of news, and counts them', async () => {
    optedOut.add('bo@shop.test');
    const run = await runAnnouncements(env, { now: NOW, list: [listItem(['ann@shop.test', 'bo@shop.test'])], paceMs: 0 });
    expect(sent).toEqual(['ann@shop.test']);
    expect(run.results.opted_out).toBe(1);
  });

  it('dry run counts the named list without sending', async () => {
    const run = await runAnnouncements(env, { now: NOW, dryRun: true, list: [listItem(['ann@shop.test', 'bo@shop.test'])], paceMs: 0 });
    expect(run.recipients).toBe(2);
    expect(sent).toEqual([]);
  });
});

describe('the MAG-245 entries', () => {
  const entry = (id: string) => ANNOUNCEMENTS.find((item) => item.id === id);

  it('the self-signup check-in goes to the six jewelers, not to Haleem’s family', () => {
    const item = entry('2026-12-self-signup-checkin');
    expect(item?.audience).toBe('list');
    expect(item?.from).toBe('founder');
    expect(item?.to).toHaveLength(6);
    expect(item?.to).not.toContain('bellomonisola77@gmail.com');
  });

  it('the Monty win-back goes to Monty alone, to his dashboard, with the revised wording', () => {
    const item = entry('2026-12-holiday-winback-monty-v2');
    expect(item?.audience).toBe('test');
    expect(item?.to).toEqual(['lilmonty2008@icloud.com']);
    expect(item?.cta.path).toBe('/dashboard');
    expect(item?.paragraphs[0]).toContain('your trial ended yesterday so your builder is paused');
    expect(item?.paragraphs.join(' ')).not.toMatch(/early access|friend|forward/i);
  });
});
