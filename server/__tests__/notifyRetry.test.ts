import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dailyAlerts } from '../alerts';
import { notifyDepositPaid, notifyLead, notifyLeadChange, resendLeads, type LeadRow } from '../notify';
import { env, lead, LEAD, world } from './leadWorld';

// The shop must hear about every lead, even when the database or Resend is down
// at the moment it comes in.

const down = () => Response.json({ message: 'down' }, { status: 503 });
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
/** Lets the built-in 2 second pauses pass. */
const run = async <T>(work: Promise<T>) => {
  let done = false;
  void work.catch(() => {}).finally(() => (done = true));
  while (!done) await vi.advanceTimersByTimeAsync(500);
  return work;
};

describe('a lead email that couldn’t go out', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reads the shop again when the first read fails, and sends', async () => {
    const { state } = world({ lead: lead({ render_status: 'none' }), tenants: (read) => (read === 1 ? down() : null) });
    expect(await run(notifyLead(LEAD, 'final', env))).toBe('sent');
    expect(state.mail).toHaveLength(1);
  });

  it('stays unclaimed when the shop can’t be read, so the photo’s turn sends it', async () => {
    const { state } = world({ tenants: (read) => (read <= 2 ? down() : null) });
    expect(await run(notifyLead(LEAD, 'timeout', env))).toBe('failed');
    expect(state.leads[0].notified_at).toBeNull();
    expect(state.events).toEqual([expect.objectContaining({ type: 'email_failed', data: { reason: 'tenant_unavailable' } })]);
    expect(await run(notifyLead(LEAD, 'photo', env))).toBe('sent');
    expect(state.mail).toHaveLength(1);
  });

  it('gives the claim back when Resend is down, and confirms to the customer once', async () => {
    const { state } = world({ lead: lead({ render_status: 'none', email: 'ava@test.dev' }), mail: (call) => (call <= 2 ? down() : Response.json({ id: 'm' })) });
    expect(await run(notifyLead(LEAD, 'final', env))).toBe('failed');
    expect(state.leads[0].notified_at).toBeNull();
    expect(await run(notifyLead(LEAD, 'final', env))).toBe('sent');
    expect(state.leads[0].notified_at).not.toBeNull();
    expect(state.mail.map((mail) => mail.to[0])).toEqual(['shop@test.dev', 'shop@test.dev', 'shop@test.dev', 'ava@test.dev']);
    // The identical email carries the same key, so Resend sends it once.
    expect(new Set(state.mail.slice(0, 3).map((mail) => mail.key)).size).toBe(1);
  });

  it('keeps the claim when Resend refuses the email for good', async () => {
    const { state } = world({ lead: lead({ render_status: 'none' }), mail: () => Response.json({ message: 'bad address' }, { status: 422 }) });
    expect(await run(notifyLead(LEAD, 'final', env))).toBe('failed');
    expect(state.leads[0].notified_at).not.toBeNull();
  });

  it('is sent by the daily run: recent leads only, and not for ever', async () => {
    const old = world({ lead: lead({ created_at: hoursAgo(72) }) });
    expect(await run(resendLeads(env))).toEqual({ sent: 0, failed: 0 });
    expect(old.state.mail).toHaveLength(0);
    world({ lead: lead() });
    expect(await run(resendLeads(env))).toEqual({ sent: 0, failed: 0 });
    const tired = world({ lead: lead({ created_at: hoursAgo(20) }) });
    for (let i = 0; i < 5; i += 1) tired.state.events.push({ lead_id: LEAD, type: 'email_failed' });
    expect(await run(resendLeads(env))).toEqual({ sent: 0, failed: 0 });

    const { state } = world({ lead: lead({ created_at: hoursAgo(20) }) });
    expect(await run(dailyAlerts(env))).toMatchObject({ resent: { sent: 1, failed: 0 } });
    expect(state.mail).toHaveLength(1);
    // The photo it was waiting for is long dead.
    expect(state.mail[0].text).not.toContain('will follow');
  });
});

describe('follow-ups about a lead', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keep the first email’s subject when the total changed since', async () => {
    const { state } = world({ lead: lead({ render_status: 'none' }) });
    await notifyLead(LEAD, 'final', env);
    const first = state.mail[0].subject;
    state.leads[0].total = Number(state.leads[0].total) + 60;
    await notifyLeadChange(LEAD, state.leads[0] as unknown as LeadRow, env);
    expect(state.mail[1].subject).toBe(`Re: ${first}`);
  });

  it('a failed deposit email leaves a trace even if its event is refused', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    world({ mail: () => Response.json({ message: 'bad address' }, { status: 422 }), events: () => Response.json({ message: 'violates check constraint' }, { status: 400 }) });
    expect(await notifyDepositPaid(LEAD, 100, env)).toBe('failed');
    expect(log.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining(['deposit email failed', 'lead event not saved']));
  });
});
