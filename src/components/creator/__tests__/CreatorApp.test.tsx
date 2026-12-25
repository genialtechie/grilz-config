import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { DescribeResult } from '../../../lib/describe';
import { buildTenant } from '../../../lib/tenant/tenant';
import { OWN_SITE_CONFIG } from '../../../lib/tenant/vvslab';
import type { SceneProps } from '../../../lib/types';
import type { AfterDraft, AfterFlowProps } from '../contract';
import { blankDesign, setRange, toSpec } from '../model';
import { mount, settle, type Node } from './mount';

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
vi.mock('../../../lib/downscaleImage', () => ({ downscaleImage: async (file: unknown) => file }));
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
  vi.restoreAllMocks();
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
const askAI = async (field: string, text: string) => {
  await app.type(field, text);
  await app.tap('Build it with AI');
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
  /** Adds a photo at the file field on screen. */
  const addPicture = async (picture: string) => {
    const field = app.find((node) => node.props.type === 'file')!;
    (field.props.onChange as (event: unknown) => void)({ target: { files: [picture], value: '' } });
    await settle();
  };
  const withInspiration = async () => {
    await open();
    await app.tap('Gold 6 top');
    await app.tap('Extras:');
    await app.tap('Your idea');
    await addPicture('data:inspiration');
    await app.tap('Done');
    expect(after().design.idea?.picture).toBe('data:inspiration');
    after().onKeepEditing();
    await settle();
    await app.tap('Back');
    await app.tap('Back');
  };
  it('drops the inspiration photo when a new build is started', async () => {
    await withInspiration();
    await app.tap('Iced 8 bottom');
    expect((await finish()).idea).toBeUndefined();
  });
  it('sends the photo the AI built from, not the last build’s', async () => {
    await withInspiration();
    await addPicture('data:for-the-ai');
    await askAI('doortext', 'like this');
    expect((await finish()).idea).toEqual({ words: 'like this', picture: 'data:for-the-ai' });
  });
});

describe('CreatorApp — an AI answer that comes late', () => {
  /** Asks from the builder, goes back to it, and returns the way to let the answer in. */
  const askAndLeave = async () => {
    let land: (result: DescribeResult) => void = () => undefined;
    mocks.describeBuild.mockReturnValue(new Promise<DescribeResult>((resolve) => (land = resolve)));
    await open();
    await app.tap('Gold 6 top');
    await app.tap('Describe it');
    await askAI('aitext', 'eight teeth');
    await app.tap('Back');
    return async () => {
      land(built(8, 0, 1));
      await settle();
    };
  };
  it('leaves the screens after Done alone', async () => {
    const land = await askAndLeave();
    await app.tap('Extras:');
    await app.tap('Done');
    const sent = after().design;
    await land();
    expect(app.text()).toContain('after done');
    expect(after().design).toBe(sent);
    // The build was spent all the same.
    expect(store.get('vvs-ai-left:5550123456')).toBe('1');
  });
  it('is dropped after Start over', async () => {
    const land = await askAndLeave();
    await app.tap('Extras:');
    await app.tap('Done');
    after().onStartOver();
    await settle();
    await land();
    expect(app.text()).not.toContain('AI built it');
    expect(app.find((node) => node.props.id === 'doortext')).toBeTruthy();
  });
  it('undoes to the design as it was when the answer came', async () => {
    const land = await askAndLeave();
    await app.tap('8 bottom');
    await app.tap('Metal:');
    await land();
    expect(app.text()).toContain('AI built it');
    // The bubble's own Undo.
    const bubble = app.find((node) => node.props.className === 'undo')!;
    ((bubble.children.find((node) => typeof node !== 'string' && node.type === 'button') as Node).props.onClick as () => void)();
    await settle();
    await app.tap('Extras:');
    await app.tap('Done');
    expect(after().design.spec.teeth.map((t) => t.index)).toEqual([20, 21, 22, 23, 24, 25, 26, 27]);
  });
});

describe('CreatorApp — asking the AI', () => {
  it('a second tap while the phone is checked asks once', async () => {
    let fresh: (token: string) => void = () => undefined;
    mocks.freshPhoneToken.mockReturnValue(new Promise<string>((resolve) => (fresh = resolve)));
    await open();
    await app.type('doortext', 'iced fangs');
    const send = app.find((node) => node.props['aria-label'] === 'Build it with AI')!.props.onClick as () => void;
    send();
    send();
    fresh('proof');
    await settle();
    expect(mocks.describeBuild).toHaveBeenCalledTimes(1);
    // And it can be asked again after.
    await app.tap('Describe it');
    await askAI('aitext', 'gold instead');
    expect(mocks.describeBuild).toHaveBeenCalledTimes(2);
  });
  it('texts one code for two presses, and says why a new one could not be sent', async () => {
    mocks.rememberedPhone.mockReturnValue(null);
    mocks.startPhoneCode.mockResolvedValueOnce({ ok: true }).mockResolvedValue({ ok: false, error: 'Too many tries. Wait a few minutes.' });
    await open();
    await askAI('doortext', 'iced fangs');
    await app.type('aname', 'Marcus');
    await app.type('aphone', '5550123456');
    const text = app.find((node) => node.type === 'button' && node.props.className === 'cta')!.props.onClick as () => void;
    text();
    text();
    await settle();
    expect(mocks.startPhoneCode).toHaveBeenCalledTimes(1);
    // Half a minute later the link to send another is there.
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31_000);
    await settle(600);
    await app.tap('Send a new code');
    expect(app.text()).toContain('Too many tries. Wait a few minutes.');
  });
});

describe('CreatorApp — Keep editing', () => {
  it('hands back what they chose on Your grill, until a new build', async () => {
    const draft: AfterDraft = { name: 'Marcus', phone: '', note: 'for my birthday', addOns: ['polish'], promoCode: '', promo: null, promoMessage: '' };
    const finish = async () => {
      await app.tap('Extras:');
      await app.tap('Done');
    };
    await open();
    await app.tap('Gold 6 top');
    await finish();
    expect(after().kept?.current).toBeNull();
    after().kept!.current = draft;
    after().onKeepEditing();
    await settle();
    await finish();
    expect(after().kept?.current).toEqual(draft);
    after().onKeepEditing();
    await settle();
    await app.tap('Back');
    await app.tap('Back');
    await app.tap('Iced 8 bottom');
    await finish();
    expect(after().kept?.current).toBeNull();
  });
});
