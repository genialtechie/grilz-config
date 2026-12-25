import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { SceneProps } from '../../../lib/types';
import type { AfterFlowProps } from '../contract';
import { mount, settle } from './mount';

const mocks = vi.hoisted(() => ({
  capturePreview: vi.fn(),
  captureToothMask: vi.fn(),
  capturePhotoStill: vi.fn(),
}));
vi.mock('../../../lib/capturePreview', () => ({ capturePreview: mocks.capturePreview, captureToothMask: mocks.captureToothMask }));
vi.mock('../../../lib/photoStage', () => ({ capturePhotoStill: mocks.capturePhotoStill }));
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

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.assign(seen, { stage: null, after: null });
  Object.values(mocks).forEach((mock) => mock.mockReset());
  mocks.capturePreview.mockReturnValue('data:preview');
  mocks.captureToothMask.mockReturnValue('data:mask');
  mocks.capturePhotoStill.mockReturnValue({ image: 'data:still', labels: 'data:labels' });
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
