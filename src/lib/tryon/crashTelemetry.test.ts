/**
 * Tests for the crash-telemetry session record (CRASH_FIX). The
 * heartbeat itself is browser-only; what is testable here is the
 * read path: a recent record is returned, a stale/malformed one is
 * not, so the Test readout never shows a phantom "last session".
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readLastSession, type TryOnHeartbeat } from './crashTelemetry';

function heartbeat(overrides: Partial<TryOnHeartbeat> = {}): TryOnHeartbeat {
  return {
    v: 1,
    ts: 1_700_000_000_000,
    startedAt: 1_699_999_950_000,
    uptimeMs: 50_000,
    segRuns: 42,
    segBackend: 'webgpu',
    segMs: 35,
    gateState: 'visible',
    contextLost: 0,
    errors: [],
    ...overrides,
  };
}

describe('readLastSession', () => {
  const store = new Map<string, string>();
  const fakeWindow = {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    },
  };

  beforeEach(() => {
    store.clear();
    vi.stubGlobal('window', fakeWindow);
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns null when there is no record', () => {
    expect(readLastSession()).toBeNull();
  });

  it('returns a recent record', () => {
    store.set('vvslab-tryon-heartbeat', JSON.stringify(heartbeat()));
    expect(readLastSession()?.segRuns).toBe(42);
  });

  it('returns null when the record is stale (> 120 s old)', () => {
    store.set('vvslab-tryon-heartbeat', JSON.stringify(heartbeat({ ts: 1_700_000_000_000 - 121_000 })));
    expect(readLastSession()).toBeNull();
  });

  it('returns a record just inside the window', () => {
    store.set('vvslab-tryon-heartbeat', JSON.stringify(heartbeat({ ts: 1_700_000_000_000 - 119_000 })));
    expect(readLastSession()?.segBackend).toBe('webgpu');
  });

  it('returns null for malformed JSON', () => {
    store.set('vvslab-tryon-heartbeat', '{not json');
    expect(readLastSession()).toBeNull();
  });

  it('returns null for the wrong schema version', () => {
    store.set('vvslab-tryon-heartbeat', JSON.stringify(heartbeat({ v: 2 as 1 })));
    expect(readLastSession()).toBeNull();
  });
});
