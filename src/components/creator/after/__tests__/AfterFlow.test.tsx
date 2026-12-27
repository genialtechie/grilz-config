import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEMPLATES } from '../../../../admin/templates';
import type { LeadOutcome, LeadSubmission } from '../../../../lib/leads';
import type { RenderSpec } from '../../../../lib/renderSpec';
import { buildTenant } from '../../../../lib/tenant/tenant';
import { TenantContext } from '../../../../lib/tenant/tenantContext';
import type { AfterFlowProps, CreatorDesign } from '../../contract';
import { mount, settle } from './mount';

const mocks = vi.hoisted(() => ({
  submitLead: vi.fn(),
  startPhoneCode: vi.fn(),
  confirmPhoneCode: vi.fn(),
  freshPhoneToken: vi.fn(),
  rememberedPhone: vi.fn(),
  forgetPhone: vi.fn(),
  warmPhoneCode: vi.fn(),
  phoneTokenIsOld: vi.fn(),
}));
vi.mock('../../../../lib/leads', () => ({ submitLead: mocks.submitLead, addToLead: vi.fn(), checkPromo: vi.fn() }));
vi.mock('../../../../lib/phoneAuth', () => mocks);
vi.mock('../../../../lib/analytics', () => ({ trackAnalyticsEvent: vi.fn(), analyticsContext: () => ({}) }));
vi.mock('../../../../lib/turnstile', () => ({ TURNSTILE_SITE_KEY: 'site-key' }));
vi.mock('../../../../tryon/TryOn', () => ({ default: ({ signature }: { signature: string }) => `camera: ${signature}` }));
vi.mock('../../../../tryon/watcher', () => ({ warmWatcher: () => Promise.resolve(null) }));

import { AfterFlow } from '../AfterFlow';

const store = new Map<string, string>();
const replaced: string[] = [];
let issued = 0;
/** How long Cloudflare takes to make a token. */
let tokenDelay = 0;

const browser = (search = '') => {
  const win = {
    location: { search, host: 'vvslab.io', origin: 'https://vvslab.io', pathname: '/b/test', href: `https://vvslab.io/b/test${search}` },
    history: { state: null, replaceState: (_state: unknown, _title: string, url: string) => replaced.push(url) },
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    // A widget makes one token, as Cloudflare's does.
    turnstile: {
      render: (_element: unknown, options: { callback: (token: string) => void }) => {
        setTimeout(() => options.callback(`token-${++issued}`), tokenDelay);
        return `widget-${issued}`;
      },
      remove: () => undefined,
      reset: () => undefined,
    },
  };
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', { querySelector: () => null, activeElement: null });
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) });
};

const design: CreatorDesign = {
  spec: { teeth: [{ index: 7, metal: 'yellow', karat: '14k', type: 'plain', style: 'solid', setting: 'honeycomb', stone: 'moissanite' }], cut: 'deep', fangs: false, inscriptions: [], vision: '' } as unknown as RenderSpec,
  summary: '1 top',
  total: 100,
  deposit: null,
  preview: '',
};
const open = (over: Partial<CreatorDesign> = {}, template = 'full', kept?: AfterFlowProps['kept']) =>
  mount(
    <TenantContext.Provider value={buildTenant('test', TEMPLATES.find((item) => item.id === template)!.build('Test Shop'))}>
      <AfterFlow design={{ ...design, ...over }} kept={kept} onKeepEditing={() => undefined} onStartOver={() => undefined} />
    </TenantContext.Provider>,
  );

const refused = (code: string, error = 'Something went wrong. Please try again.'): LeadOutcome => ({ ok: false, code, error });
const accepted: LeadOutcome = { ok: true, receipt: { leadId: 'lead-1', token: 'receipt' } };
const sent = () => mocks.submitLead.mock.calls.map(([submission]) => submission as LeadSubmission);
const send = 'See it on my teeth';

beforeEach(() => {
  store.clear();
  replaced.length = 0;
  issued = 0;
  tokenDelay = 0;
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.rememberedPhone.mockReturnValue(null);
  mocks.startPhoneCode.mockResolvedValue({ ok: true });
  // As the real one: the code works once.
  mocks.confirmPhoneCode.mockResolvedValueOnce({ ok: true, token: 'proof', phone: '+15550123456' }).mockResolvedValue({ ok: false, error: 'Send a code to this number first.' });
  mocks.freshPhoneToken.mockResolvedValue('proof');
  browser();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const toCode = async (flow: ReturnType<typeof open>) => {
  await settle();
  flow.type('given-name', 'Marcus');
  flow.type('tel-national', '5550123456');
  await settle();
  flow.tap(send);
  await settle();
};

describe('AfterFlow — sending', () => {
  it('keeps what they typed through "Keep editing", and forgets it once sent', async () => {
    mocks.submitLead.mockResolvedValue(accepted);
    const kept: NonNullable<AfterFlowProps['kept']> = { current: null };
    const first = open({}, 'full', kept);
    await settle();
    first.type('given-name', 'Marcus');
    first.type('tel-national', '5550123456');
    await settle();
    expect(kept.current).toMatchObject({ name: 'Marcus', phone: expect.stringContaining('555') });
    // Back from the builder: a new screen, with nothing typed this time.
    const again = open({}, 'full', kept);
    await settle();
    again.tap(send);
    await settle();
    again.type('one-time-code', '123456');
    await settle();
    expect(sent().at(-1)).toMatchObject({ name: 'Marcus' });
    expect(kept.current).toBeNull();
  });

  it('opens the camera only once the design is sent, signed with the shop', async () => {
    mocks.submitLead.mockResolvedValue(accepted);
    const flow = open();
    await toCode(flow);
    expect(flow.text()).not.toContain('camera: ');
    flow.type('one-time-code', '123456');
    await settle(60);
    expect(sent()[0]).toMatchObject({ photo: false, phoneToken: 'proof' });
    expect(flow.text()).toContain('camera: Designed at');
  });

  it('a design with no top front teeth is sent as before, without a camera', async () => {
    mocks.submitLead.mockResolvedValue(accepted);
    const flow = open({ spec: { ...design.spec, teeth: [{ ...design.spec.teeth[0], index: 23 }] } });
    await settle();
    expect(flow.button(send)).toBeUndefined();
    flow.type('given-name', 'Marcus');
    flow.type('tel-national', '5550123456');
    await settle();
    flow.tap('Send to Test Shop');
    await settle();
    flow.type('one-time-code', '123456');
    await settle(60);
    expect(sent()).toHaveLength(1);
    expect(flow.text()).not.toContain('camera: ');
  });

  it('keeps a new number typed over the remembered one through "Keep editing"', async () => {
    mocks.submitLead.mockResolvedValue(accepted);
    mocks.rememberedPhone.mockReturnValue({ phone: '+15550123456', token: 'old' });
    const kept: NonNullable<AfterFlowProps['kept']> = { current: null };
    const first = open({}, 'full', kept);
    await settle();
    first.tap('Change');
    await settle();
    first.type('given-name', 'Marcus');
    first.type('tel-national', '5550199999');
    await settle();
    const again = open({}, 'full', kept);
    await settle();
    again.tap(send);
    await settle();
    // The new number gets the code; the old one is never sent.
    expect(mocks.startPhoneCode).toHaveBeenCalledTimes(1);
    expect(mocks.startPhoneCode.mock.calls[0][0]).toContain('5550199999');
    expect(sent()).toHaveLength(0);
  });

  it('sends the AI words in the note at a shop that doesn’t take ideas', async () => {
    mocks.submitLead.mockResolvedValue(accepted);
    const flow = open({ idea: { words: 'iced 6 top' } }, 'gold');
    await toCode(flow);
    flow.type('one-time-code', '123456');
    await settle();
    expect(sent()[0].spec.vision).toBe('');
    expect(sent()[0].note).toBe('iced 6 top');
  });

  it('after a code is accepted but the send fails, one tap sends it again with a new human check', async () => {
    mocks.submitLead.mockResolvedValueOnce(refused('unavailable')).mockResolvedValue(accepted);
    const flow = open();
    await toCode(flow);
    // Cloudflare takes a moment to make the next token; the retry waits for it.
    tokenDelay = 60;
    flow.type('one-time-code', '123456');
    await settle();
    expect(flow.text()).toContain('Something went wrong. Please try again.');
    flow.tap(send);
    await settle(100);
    expect(sent().map((submission) => submission.turnstile)).toEqual(['token-1', 'token-2']);
    expect(mocks.startPhoneCode).toHaveBeenCalledTimes(1);
    expect(flow.button(send)).toBeUndefined();
    expect(flow.text()).toContain('What happens next');
  });

  it('a phone the server no longer accepts gets a new code, then a new human check', async () => {
    mocks.rememberedPhone.mockReturnValue({ phone: '+15550123456', token: 'old' });
    store.set('vvs-first-name', 'Marcus');
    mocks.submitLead.mockResolvedValueOnce(refused('unverified')).mockResolvedValue(accepted);
    const flow = open();
    await settle();
    flow.tap(send);
    await settle();
    flow.type('one-time-code', '123456');
    await settle();
    expect(sent().map((submission) => [submission.phoneToken, submission.turnstile])).toEqual([
      ['proof', 'token-1'],
      ['proof', 'token-2'],
    ]);
    expect(flow.text()).toContain('What happens next');
  });

  it('two taps while the phone’s proof refreshes send one design', async () => {
    mocks.rememberedPhone.mockReturnValue({ phone: '+15550123456', token: 'old' });
    store.set('vvs-first-name', 'Marcus');
    mocks.freshPhoneToken.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve('proof'), 40)));
    mocks.submitLead.mockResolvedValue(accepted);
    const flow = open();
    await settle();
    const tap = flow.button(send)!.props.onClick as () => void;
    tap();
    tap(); // before the button has changed
    await settle(5);
    expect(flow.button('Sending…')?.props.disabled).toBe(true);
    (flow.button('Sending…')!.props.onClick as () => void)();
    await settle(80);
    expect(mocks.freshPhoneToken).toHaveBeenCalledTimes(1);
    expect(sent()).toHaveLength(1);
  });
});

describe('AfterFlow — the phone library', () => {
  const focusName = (flow: ReturnType<typeof open>) => (flow.find((node) => node.type === 'div' && 'onFocus' in node.props)!.props.onFocus as () => void)();

  it('downloads when they reach the name or phone, not on opening', async () => {
    const flow = open();
    await settle();
    expect(mocks.warmPhoneCode).not.toHaveBeenCalled();
    focusName(flow);
    expect(mocks.warmPhoneCode).toHaveBeenCalled();
  });

  it('downloads for a remembered phone only when its proof is old', async () => {
    mocks.rememberedPhone.mockReturnValue({ phone: '+15550123456', token: 'proof' });
    const fresh = open();
    await settle();
    focusName(fresh);
    expect(mocks.warmPhoneCode).not.toHaveBeenCalled();
    mocks.phoneTokenIsOld.mockReturnValue(true);
    open();
    await settle();
    expect(mocks.warmPhoneCode).toHaveBeenCalledTimes(1);
  });
});

describe('AfterFlow — back from paying the deposit', () => {
  it('says the order started, and never asks to send, when this browser has no record of the design', async () => {
    browser('?deposit=paid');
    const flow = open({ spec: { ...design.spec, teeth: [] } });
    await settle();
    expect(flow.text()).toContain('Order started');
    expect(flow.text()).toContain('What happens next');
    expect(flow.button(send)).toBeUndefined();
    expect(flow.text()).not.toContain('$0');
    expect(replaced).toEqual(['/b/test']);
  });

  it('still shows the sent design when there is one', async () => {
    store.set('vvs-after-sent', JSON.stringify({ tenant: 'test', receipt: { leadId: 'lead-1', token: 't' }, name: 'Marcus', phone: '+15550123456', at: Date.now() }));
    browser('?deposit=paid');
    const flow = open();
    await settle();
    expect(flow.text()).toContain('may text you at');
    expect(replaced).toEqual(['/b/test']);
    expect(store.get('vvs-after-paid')).toBe('lead-1');
  });
});
