import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { DescribeResult } from '../../../lib/describe';
import { buildTenant } from '../../../lib/tenant/tenant';
import { OWN_SITE_CONFIG } from '../../../lib/tenant/vvslab';
import type { SceneProps } from '../../../lib/types';
import type { AfterFlowProps } from '../contract';
import { blankDesign, setRange, toSpec } from '../model';
import { mount, settle } from './mount';

const mocks = vi.hoisted(() => ({
  capturePreview: vi.fn(),
  captureToothMask: vi.fn(),
  capturePhotoStill: vi.fn(),
  describeBuild: vi.fn(),
  startPhoneCode: vi.fn(),
  confirmPhoneCode: vi.fn(),
  freshPhoneToken: vi.fn(),
  rememberedPhone: vi.fn(),
  forgetPhone: vi.fn(),
}));
vi.mock('../../../lib/capturePreview', () => ({ capturePreview: mocks.capturePreview, captureToothMask: mocks.captureToothMask }));
vi.mock('../../../lib/photoStage', () => ({ capturePhotoStill: mocks.capturePhotoStill }));
vi.mock('../../../lib/describe', () => ({ describeBuild: mocks.describeBuild }));
vi.mock('../../../lib/phoneAuth', () => ({
  startPhoneCode: mocks.startPhoneCode,
  confirmPhoneCode: mocks.confirmPhoneCode,
  freshPhoneToken: mocks.freshPhoneToken,
  rememberedPhone: mocks.rememberedPhone,
  forgetPhone: mocks.forgetPhone,
}));
vi.mock('../../../lib/analytics', () => ({ trackAnalyticsEvent: vi.fn(), identifyShopper: vi.fn() }));

/** What the builder last handed to the 3D and to the screens after Done. */
const seen = vi.hoisted(() => ({ stage: null as unknown, after: null as unknown }));
vi.mock('../CreatorStage', () => ({
  default: function Stage(props: SceneProps & { onReady?: (state: unknown) => void }) {
    seen.stage = props;
    const { onReady } = props;
    useEffect(() => onReady?.({ scene: { traverse: () => undefined, updateMatrixWorld: () => undefined }, invalidate: () => undefined }), [onReady]);
    return null;
  },
}));
vi.mock('../after/AfterFlow', () => ({
  AfterFlow: function After(props: AfterFlowProps) {
    seen.after = props;
    return 'after done';
  },
}));

import CreatorApp from '../CreatorApp';

const shop = buildTenant('vvslab', OWN_SITE_CONFIG, true);
/** The AI's answer: a plain set of this many teeth. */
const built = (top: number, bottom: number, buildsLeft = 2): DescribeResult => ({ ok: true, spec: toSpec(setRange(blankDesign(shop), top, bottom))!, note: '', closest: false, buildsLeft });

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.assign(seen, { stage: null, after: null });
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.capturePreview.mockReturnValue('data:preview');
  mocks.captureToothMask.mockReturnValue('data:mask');
  mocks.capturePhotoStill.mockReturnValue({ image: 'data:still', labels: 'data:labels' });
  mocks.rememberedPhone.mockReturnValue({ phone: '+15550123456', token: 'proof' });
  mocks.freshPhoneToken.mockResolvedValue('proof');
  mocks.describeBuild.mockResolvedValue(built(8, 0));
  const localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value), removeItem: (key: string) => void store.delete(key) };
  const listen = { addEventListener: () => undefined, removeEventListener: () => undefined };
  vi.stubGlobal('localStorage', localStorage);
  vi.stubGlobal('window', { ...listen, localStorage, location: { search: '', hash: '', pathname: '/configurator', origin: 'https://vvslab.io', host: 'vvslab.io' }, setTimeout, clearTimeout, setInterval, clearInterval, matchMedia: () => ({ matches: true }) });
  vi.stubGlobal('document', { ...listen, documentElement: { style: {} }, getElementById: () => null, querySelector: () => null });
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});
afterEach(async () => {
  app?.unmount();
  await settle();
  vi.unstubAllGlobals();
});

let app: ReturnType<typeof mount>;
const open = async () => {
  app = mount(
    <MemoryRouter>
      <CreatorApp />
    </MemoryRouter>,
  );
  await settle();
};
const after = () => seen.after as AfterFlowProps;

describe('CreatorApp — Done', () => {
  it('draws no tooth masks when the photo still was taken', async () => {
    await open();
    await app.tap('Two-tone');
    await app.tap('Extras:');
    await app.tap('Done');
    expect(after().design.photo).toEqual({ image: 'data:still', labels: 'data:labels' });
    expect(after().design.masks).toBeUndefined();
    expect(mocks.captureToothMask).not.toHaveBeenCalled();
  });
  it('draws them when it could not be taken', async () => {
    mocks.capturePhotoStill.mockImplementation(() => {
      throw new Error('no canvas');
    });
    await open();
    await app.tap('Two-tone');
    await app.tap('Extras:');
    await app.tap('Done');
    expect(after().design.photo).toBeNull();
    expect(after().design.masks?.length).toBe(mocks.captureToothMask.mock.calls.length);
    expect(after().design.masks?.length).toBeGreaterThan(0);
  });
});

describe('CreatorApp — the idea the shop gets', () => {
  const askAI = async (field: string, text: string) => {
    await app.type(field, text);
    await app.tap('Build it with AI');
  };
  const finish = async () => {
    await app.tap('Extras:');
    await app.tap('Done');
    return after().design;
  };
  it('puts what they typed first, then what they told the AI', async () => {
    await open();
    await askAI('doortext', 'iced fangs');
    await app.tap('Extras:');
    await app.tap('Your idea');
    const idea = app.find((node) => node.type === 'textarea')!;
    (idea.props.onChange as (event: unknown) => void)({ target: { value: 'with my dog’s name' } });
    const design = await finish();
    expect(design.idea?.words).toBe('with my dog’s name / iced fangs');
    expect(design.spec.vision).toBe('with my dog’s name / iced fangs');
  });
  it('drops the AI words when a new build is started', async () => {
    await open();
    await askAI('doortext', 'iced fangs');
    await app.tap('Back');
    await app.tap('Gold 6 top');
    const design = await finish();
    expect(design.idea).toBeUndefined();
    expect(design.spec.vision).toBe('');
  });
});
