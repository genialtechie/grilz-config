import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleLead } from '../leads';
import { notifyLead } from '../notify';
import { env, spec, stage, world } from './leadWorld';

// What the shopper waits for when sending a design, with everything stubbed at the network edge.

const send = async (patch: Record<string, unknown>, defer: (work: Promise<unknown>) => void, extra = {}) =>
  handleLead({ tenant: 'gold-lab', configVersion: 3, name: 'Ava', contact: '@ava.test', spec, photo: false, elapsedMs: 30_000, preview: `data:image/jpeg;base64,${(await stage()).image}`, ...patch }, '10.7.0.1', { ...env, ...extra }, defer);

describe('sending a design', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('answers before the picture is stored, and the shop’s email still carries it', async () => {
    let release = () => {};
    const { state, defer, settle } = world({ lead: null, upload: () => new Promise((resolve) => (release = () => resolve(null))) });
    expect((await send({}, defer)).status).toBe(200);
    expect(state.files.size).toBe(0);
    expect(state.leads[0].preview_path).toMatch(/\/preview\.jpg$/);
    release();
    await settle();
    expect(state.mail[0].attachments).toEqual([expect.objectContaining({ content_id: 'preview' })]);
  });

  it('waits a moment for the picture when the photo is refused at once', async () => {
    const { state, defer } = world({ lead: null, upload: () => new Promise((resolve) => setTimeout(() => resolve(null), 500)) });
    await send({ photo: true }, defer);
    expect(await notifyLead(String(state.leads[0].id), 'final', env)).toBe('sent');
    expect(state.mail[0].attachments).toHaveLength(1);
  });

  it('forgets the picture when storing it fails, and still emails the shop', async () => {
    const { state, defer, settle } = world({ lead: null, upload: async () => new Response('no', { status: 500 }) });
    await send({}, defer);
    await settle();
    expect(state.leads[0].preview_path).toBeNull();
    expect(state.mail).toHaveLength(1);
  });

  it('spends the one-time human check only on a request that is otherwise fine', async () => {
    const { state, defer } = world({ lead: null });
    const human = { TURNSTILE_SECRET_KEY: 't' };
    const checks = () => state.calls.filter((call) => call.includes('siteverify')).length;
    expect((await send({ turnstile: 'one-time-token', name: '' }, defer, human)).status).toBe(400);
    expect((await send({ turnstile: 'one-time-token', contact: '' }, defer, human)).status).toBe(400);
    expect((await send({ turnstile: 'one-time-token', email: 'nope' }, defer, human)).status).toBe(400);
    expect(checks()).toBe(0);
    expect(await send({ turnstile: 'one-time-token' }, defer, human)).toMatchObject({ status: 400, body: { code: 'verify' } });
    expect(checks()).toBe(1);
    expect(state.leads).toHaveLength(0);
  });
});
