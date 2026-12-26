import { afterEach, describe, expect, it, vi } from 'vitest';
import { health } from '../health';
import { handleLead, leadToken } from '../leads';
import { handleRender } from '../render';
import { env, LEAD, spec, stage, TENANT, world } from './leadWorld';

// A lead's studio photo when OpenAI times out or the connection drops: the
// shop's allowance is settled, the lead stops waiting and the shop hears.

const image = (base64: string) => Response.json({ data: [{ b64_json: base64 }], usage: { input_tokens: 100, output_tokens: 100 } });
const timeout = () => new DOMException('The operation was aborted due to timeout', 'TimeoutError');
let ip = 0;

async function shoot(openai: (call: number) => Promise<Response>, refused?: string) {
  const { state, defer, settle } = world({ openai, refused });
  const still = await stage();
  const photo = { image: `data:image/jpeg;base64,${still.image}`, labels: `data:image/png;base64,${still.labels}` };
  const result = await handleRender({ tenant: 'gold-lab', image: photo.image, spec, photo, leadId: LEAD, leadToken: leadToken(LEAD, TENANT, env) }, `10.8.0.${(ip += 1)}`, env, defer);
  await settle();
  return { result, state, still };
}

describe('a lead’s photo when OpenAI drops', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['times out', timeout(), 504],
    ['drops the connection', new TypeError('fetch failed'), 502],
  ])('settles the lead and the allowance when the call %s', async (_name, error, status) => {
    const { result, state } = await shoot(async () => {
      throw error;
    });
    expect(result.status).toBe(status);
    expect(state.usage[0]).toMatchObject({ generations: 1, outcome: 'failed' });
    expect(state.leads[0]).toMatchObject({ render_status: 'failed' });
    expect(state.mail).toHaveLength(1);
    expect(state.mail[0].text).not.toContain('will follow');
  });

  it('does the same when the answer is cut off halfway', async () => {
    const { result, state } = await shoot(async () => new Response(new ReadableStream({ start: (stream) => stream.error(new TypeError('terminated')) })));
    expect(result.status).toBe(502);
    expect(state.usage[0]).toMatchObject({ outcome: 'failed' });
  });

  it('falls back to the still when the retry times out', async () => {
    const drifted = (await stage('#c9cacc', 140)).image;
    const { result, state, still } = await shoot(async (call) => {
      if (call === 1) return image(drifted);
      throw timeout();
    });
    expect(result).toMatchObject({ status: 200, body: { checked: false, image: `data:image/jpeg;base64,${still.image}` } });
    expect(state.usage[0]).toMatchObject({ generations: 1, outcome: 'ok' });
    expect(state.leads[0]).toMatchObject({ render_status: 'ready' });
  });
});

describe('which leads get a photo', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('a second request while the first photo is being made costs nothing and pauses nothing', async () => {
    const { result, state } = await shoot(async () => image('x'), 'running');
    expect(result).toMatchObject({ status: 409, body: { code: 'done' } });
    expect(state.openai).toBe(0);
    expect(state.leads[0]).toMatchObject({ render_status: 'rendering' });
    expect(state.mail).toHaveLength(0);
  });

  it.each([
    ['only the OpenAI key', { OPENAI_API_KEY: 'o' }, 'rendering', true],
    ['only the FLUX key', { FLUX_API_KEY: 'f' }, 'rendering', true],
    ['the key of the provider not in use', { FLUX_API_KEY: 'f', RENDER_PROVIDER: 'openai' }, 'none', false],
  ])('follows the provider in use: %s', async (_name, keys, status, ready) => {
    const { state } = world({ lead: null });
    const photoEnv = { ...env, OPENAI_API_KEY: undefined, ...keys };
    const sent = await handleLead({ tenant: 'gold-lab', configVersion: 3, name: 'Ava', contact: '@ava.test', spec, photo: true, elapsedMs: 30_000 }, '10.8.1.1', photoEnv, (work) => void work.catch(() => {}));
    expect(sent.status).toBe(200);
    expect(state.leads[0]).toMatchObject({ render_status: status });
    expect((await health(photoEnv)).body.checks.aiPhotos).toBe(ready);
  });
});
