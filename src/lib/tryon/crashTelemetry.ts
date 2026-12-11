/**
 * Crash telemetry for the try-on page (CRASH_FIX, Dec 11 2026).
 *
 * The Dec 11 phone crash left NO trace: an iOS Safari tab death
 * ("A problem repeatedly occurred") is a client-side jetsam kill and
 * no server log ever sees it. So the page now leaves a trace itself:
 *
 * - A 1s heartbeat written to localStorage while the camera is live:
 *   uptime, segmenter run count + backend + last run ms, gate state,
 *   WebGL context-loss count, and the last few window errors. Only
 *   counters and timings — no video frames, no landmarks, nothing
 *   leaves the device.
 * - `window.onerror` / `unhandledrejection` capture into the same
 *   record, and `webglcontextlost` / `webglcontextrestored` on the
 *   try-on canvas.
 * - On the next load, `readLastSession()` returns the previous
 *   heartbeat when it is recent (<= 120 s old): the previous session
 *   ended abruptly, most plausibly a crash. The Test readout shows it,
 *   so the next crash tells us the backend, the run count and the
 *   uptime at death instead of nothing.
 *
 * No network beacon: there is no telemetry endpoint in this repo, and
 * a beacon to nowhere helps nobody. The localStorage record IS the log.
 */

export type TryOnHeartbeat = {
  /** Schema version. */
  v: 1;
  /** Wall clock (Date.now()) of the last heartbeat write. */
  ts: number;
  /** Wall clock of the session start. */
  startedAt: number;
  /** ms since the session started. */
  uptimeMs: number;
  /** Segmenter runs completed this session. */
  segRuns: number;
  /** Segmenter backend this session ('off' = never started). */
  segBackend: 'off' | 'loading' | 'webgpu' | 'wasm' | 'unavailable';
  /** Last segmenter run, ms (null = no run yet). */
  segMs: number | null;
  /** Smile-gate state at last heartbeat. */
  gateState: string;
  /** WebGL context-loss events this session. */
  contextLost: number;
  /** Last window errors (max 5, newest last). */
  errors: string[];
};

const HEARTBEAT_KEY = 'vvslab-tryon-heartbeat';
/** A heartbeat this old is a previous session, not a live one. */
const STALE_MS = 120_000;
const MAX_ERRORS = 5;

export type TelemetrySnapshot = {
  segRuns: number;
  segBackend: TryOnHeartbeat['segBackend'];
  segMs: number | null;
  gateState: string;
  contextLost: number;
  errors: string[];
};

/**
 * The live telemetry state. A module singleton: the canvas, the page
 * and the segmenter loop all write into the same record, and the
 * heartbeat interval flushes it to localStorage.
 */
class CrashTelemetry {
  private startedAt = 0;
  private running = false;
  private segRuns = 0;
  private segBackend: TryOnHeartbeat['segBackend'] = 'off';
  private segMs: number | null = null;
  private gateState = 'hidden';
  private contextLost = 0;
  private errors: string[] = [];
  private errorListenersAttached = false;

  start(): void {
    if (this.running) return;
    this.running = true;
    this.startedAt = Date.now();
    this.segRuns = 0;
    this.segBackend = 'off';
    this.segMs = null;
    this.gateState = 'hidden';
    this.contextLost = 0;
    this.errors = [];
    this.attachErrorListeners();
    this.flush();
  }

  stop(): void {
    this.running = false;
  }

  private attachErrorListeners(): void {
    if (this.errorListenersAttached || typeof window === 'undefined') return;
    this.errorListenersAttached = true;
    window.addEventListener('error', (event) => {
      this.noteError(`error: ${event.message || 'unknown'}`);
    });
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
      this.noteError(`unhandledrejection: ${reason}`);
    });
  }

  noteError(message: string): void {
    this.errors.push(message.slice(0, 200));
    if (this.errors.length > MAX_ERRORS) this.errors.splice(0, this.errors.length - MAX_ERRORS);
  }

  noteSegRun(backend: 'webgpu' | 'wasm', ms: number): void {
    this.segRuns++;
    this.segBackend = backend;
    this.segMs = ms;
  }

  noteSegUnavailable(): void {
    this.segBackend = 'unavailable';
  }

  noteSegLoading(): void {
    if (this.segBackend === 'off') this.segBackend = 'loading';
  }

  noteContextLost(): void {
    this.contextLost++;
  }

  noteGateState(state: string): void {
    this.gateState = state;
  }

  snapshot(): TelemetrySnapshot {
    return {
      segRuns: this.segRuns,
      segBackend: this.segBackend,
      segMs: this.segMs,
      gateState: this.gateState,
      contextLost: this.contextLost,
      errors: [...this.errors],
    };
  }

  /** Write the current heartbeat to localStorage. No-op when not started. */
  flush(): void {
    if (!this.running || typeof window === 'undefined') return;
    try {
      const now = Date.now();
      const heartbeat: TryOnHeartbeat = {
        v: 1,
        ts: now,
        startedAt: this.startedAt,
        uptimeMs: now - this.startedAt,
        segRuns: this.segRuns,
        segBackend: this.segBackend,
        segMs: this.segMs,
        gateState: this.gateState,
        contextLost: this.contextLost,
        errors: [...this.errors],
      };
      window.localStorage.setItem(HEARTBEAT_KEY, JSON.stringify(heartbeat));
    } catch {
      // Storage full / private mode: telemetry is best-effort, never fatal.
    }
  }
}

export const crashTelemetry = new CrashTelemetry();

/**
 * The previous session's last heartbeat, when it ended recently —
 * i.e. the previous session did not shut down cleanly. Returns null
 * when there is no record, the record is stale, or it is malformed.
 * Call once on page load, before the new session overwrites it.
 */
export function readLastSession(): TryOnHeartbeat | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(HEARTBEAT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TryOnHeartbeat;
    if (parsed?.v !== 1 || typeof parsed.ts !== 'number') return null;
    if (Date.now() - parsed.ts > STALE_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}
