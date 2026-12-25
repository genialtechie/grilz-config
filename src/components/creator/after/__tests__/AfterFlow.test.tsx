import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEMPLATES } from '../../../../admin/templates';
import type { LeadOutcome, LeadSubmission } from '../../../../lib/leads';
import type { RenderSpec } from '../../../../lib/renderSpec';
import { buildTenant } from '../../../../lib/tenant/tenant';
import { TenantContext } from '../../../../lib/tenant/tenantContext';
import type { CreatorDesign } from '../../contract';
import { mount, settle } from './mount';

const mocks = vi.hoisted(() => ({
  submitLead: vi.fn(),
  startPhoneCode: vi.fn(),
  confirmPhoneCode: vi.fn(),
  freshPhoneToken: vi.fn(),
  rememberedPhone: vi.fn(),
  forgetPhone: vi.fn(),
  warmPhoneCode: vi.fn(),
}));
vi.mock('../../../../lib/leads', () => ({ submitLead: mocks.submitLead, addToLead: vi.fn(), checkPromo: vi.fn() }));
vi.mock('../../../../lib/phoneAuth', () => mocks);
vi.mock('../../../../lib/analytics', () => ({ trackAnalyticsEvent: vi.fn(), analyticsContext: () => ({}) }));
vi.mock('../../../../lib/turnstile', () => ({ TURNSTILE_SITE_KEY: 'site-key' }));
vi.mock('../../../../lib/hooks/useAiRender', () => ({ useAiRender: () => ({ status: 'idle', image: null, rendersLeft: 3, start: vi.fn() }) }));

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
const open = (over: Partial<CreatorDesign> = {}, template = 'full') =>
  mount(
    <TenantContext.Provider value={buildTenant('test', TEMPLATES.find((item) => item.id === template)!.build('Test Shop'))}>
      <AfterFlow design={{ ...design, ...over }} onKeepEditing={() => undefined} onStartOver={() => undefined} />
    </TenantContext.Provider>,
  );

const refused = (code: string, error = 'Something went wrong. Please try again.'): LeadOutcome => ({ ok: false, code, error });
const accepted: LeadOutcome = { ok: true, receipt: { leadId: 'lead-1', token: 'receipt' } };
const sent = () => mocks.submitLead.mock.calls.map(([submission]) => submission as LeadSubmission);
const send = 'Get my free photo';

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
  it('sends the AI words in the note at a shop that doesn’t take ideas', async () => {
    mocks.submitLead.mockResolvedValue(accepted);
    const flow = open({ idea: { words: 'iced 6 top' } }, 'gold');
    await toCode(flow);
    flow.type('one-time-code', '123456');
    await settle();
    expect(sent()[0].spec.vision).toBe('');
    expect(sent()[0].note).toBe('iced 6 top');
  });
});
