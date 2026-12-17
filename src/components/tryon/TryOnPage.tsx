import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { displayTotal, offered, priceBreakdown } from '../../lib/pricing';
import { inlineTenant, loadTenant, type LoadedTenant } from '../../lib/tenant/loadTenant';
import { VVSLAB_CONFIG } from '../../lib/tenant/vvslab';
import { TRYON_DESIGN, TRYON_DESIGN_LABEL } from '../../lib/tryon/design';
import { detectInAppBrowser, IN_APP_EXIT_PATH, TRYON_TUNING, type InAppBrowser } from '../../lib/tryon/fit';
import { TEETH_PRESENT_MIN_PX } from '../../lib/tryon/teethFit';
import { TryOnCanvas, type TryOnUiState } from './TryOnCanvas';
import { TASKS_VISION_VERSION, useFaceTracker } from './useFaceTracker';
import { crashTelemetry, readLastSession, type TryOnHeartbeat } from '../../lib/tryon/crashTelemetry';
import './TryOnPage.css';

/**
 * The try-on page (SPIKE_PLAN §4.2, §5.5): `/b/:slug/try-on`, lazy-loaded,
 * unlinked from any production UI — reachable only by direct URL until
 * Haleem decides it ships.
 *
 * One design, one price, one camera. No option pickers, no lead form, no
 * analytics, no photo mode, no snapshot — all cut for the spike (§2.2).
 * The only controls are the camera ones that really work.
 */

// Same money format as the builder (Configurator.tsx).
const currencyFormatter = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const formatPrice = (value: number) => currencyFormatter.format(value).replace(/^-/, '\u2212');

const initialUiState: TryOnUiState = {
  facePresent: false,
  visible: false,
  open01: 0,
  jawOpenBlendshape: null,
  yawDeg: 0,
  mouthWidthPx: 0,
  turnSign: 0,
  r: 0,
  gapPx: 0,
  mouthSmileLeft: null,
  mouthSmileRight: null,
  gateState: 'hidden',
  segStatus: 'off',
  segMs: null,
  segRuns: 0,
  segTeethPx: null,
  teethPresence: 'unknown',
  innerWidthPx: 0,
  priorAgeMs: null,
  colour: null,
};

export default function TryOnPage() {
  const { slug = '' } = useParams();
  const lowerSlug = slug.toLowerCase();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const uiRef = useRef<TryOnUiState>(initialUiState);
  const [loaded, setLoaded] = useState<LoadedTenant | null>(() => inlineTenant(lowerSlug));
  const [tenantFailed, setTenantFailed] = useState(false);
  const [uiSnapshot, setUiSnapshot] = useState<TryOnUiState>(initialUiState);
  const [copied, setCopied] = useState(false);
  // Landmark overlay (FIX_PLAN §0): on behind `?debug` or the open Test
  // readout — never in the normal view.
  const [debugParam] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug'));
  // `?mask`: draw the teeth mask as flat green instead of gold — the same
  // look as the Snapchat reference, for judging the mask on its own.
  // `?mask=parts` shows the mask's three parts (prior / colour / polygon),
  // `?mask=prior` the raw model output.
  const [maskView] = useState<0 | 1 | 2 | 3>(() => {
    if (typeof window === 'undefined') return 0;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('mask')) return 0;
    const view = params.get('mask');
    return view === 'parts' ? 2 : view === 'prior' ? 3 : 1;
  });
  const [debugOpen, setDebugOpen] = useState(false);
  const debug = debugParam || debugOpen;
  const tracker = useFaceTracker(videoRef);
  // CRASH_FIX telemetry: the previous session's last heartbeat, read
  // once on mount — before this session overwrites it. When it is
  // recent, the previous session ended abruptly (most plausibly the
  // Dec 11 iOS tab crash) and the readout below shows what it was
  // doing when it died: backend, run count, uptime, errors.
  const [lastSession] = useState<TryOnHeartbeat | null>(() => readLastSession());
  const inApp: InAppBrowser | null = useMemo(
    () => (typeof navigator === 'undefined' ? null : detectInAppBrowser(navigator.userAgent)),
    [],
  );

  // The shop tenant, exactly the way a shop page loads it. If the demo
  // slug cannot be served by the API (offline dev), fall back to the demo
  // tenant already in the repo (VVSLAB_CONFIG) — never a real jeweler's
  // shop for a test link (SPIKE_PLAN §3.3, D2).
  useEffect(() => {
    let cancelled = false;
    const abort = new AbortController();
    void loadTenant(lowerSlug, abort.signal).then((result) => {
      if (cancelled) return;
      if (result.state === 'ok') {
        setLoaded(result);
        return;
      }
      if (lowerSlug === 'vvslab') {
        setLoaded({ state: 'ok', slug: 'vvslab', demo: true, status: 'live', version: 1, config: VVSLAB_CONFIG, preview: false, promos: false });
        return;
      }
      setTenantFailed(true);
    });
    return () => {
      cancelled = true;
      abort.abort();
    };
  }, [lowerSlug]);

  // Poll the fit state for hints + the debug readout (the canvas writes it
  // every frame; the page never re-renders per frame).
  useEffect(() => {
    if (tracker.status.state !== 'live') return;
    const timer = window.setInterval(() => setUiSnapshot({ ...uiRef.current }), 500);
    return () => window.clearInterval(timer);
  }, [tracker.status.state]);

  // CRASH_FIX heartbeat: while the camera is live, write the telemetry
  // record to localStorage every second so a tab death leaves a trace
  // (backend, run count, uptime, errors). Flushed once more on pagehide
  // so a clean exit also records its final state.
  useEffect(() => {
    if (tracker.status.state !== 'live') return;
    crashTelemetry.start();
    const timer = window.setInterval(() => crashTelemetry.flush(), 1000);
    const onPageHide = () => crashTelemetry.flush();
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', onPageHide);
      crashTelemetry.flush();
      crashTelemetry.stop();
    };
  }, [tracker.status.state]);

  const price = useMemo(() => {
    if (!loaded || loaded.state !== 'ok') return null;
    const config = loaded.config;
    if (!TRYON_DESIGN.teeth.every((tooth) => offered(config.pricing, tooth))) return 'not-offered' as const;
    const breakdown = priceBreakdown(config.pricing, TRYON_DESIGN.teeth, TRYON_DESIGN, config.catalog.addOns ?? []);
    return { ...displayTotal(config.pricing, breakdown.total, formatPrice), display: config.pricing.display };
  }, [loaded]);

  const copyLink = useCallback(() => {
    const url = window.location.href;
    const done = () => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url).then(done, done);
      return;
    }
    done();
  }, []);

  const cameraFailed = tracker.status.state === 'denied' || tracker.status.state === 'unsupported';
  const showInAppBanner = Boolean(inApp) && cameraFailed;
  const hint = useMemo(() => {
    if (tracker.status.state !== 'live') return '';
    if (!uiSnapshot.facePresent) return 'Face the camera';
    if (!uiSnapshot.visible && Math.abs(uiSnapshot.yawDeg) > 25) return 'Face the camera — turn back a little';
    if (!uiSnapshot.visible) return 'Smile to see your grillz';
    return 'Smile, talk, turn your head — the grillz follow your mouth';
  }, [tracker.status.state, uiSnapshot]);

  return (
    <main className="tryon">
      <header className="tryon__header">
        <div>
          <h1 className="tryon__title">Try it on</h1>
          <p className="tryon__design">{TRYON_DESIGN_LABEL}</p>
        </div>
        <p className="tryon__price" aria-live="polite">
          {price === null
            ? '…'
            : price === 'not-offered'
              ? 'Not offered here'
              : // A `from` shop's text already reads "From $X" — no "Total " prefix (FIX_PLAN §4).
                price.display === 'from' || price.amount === null
                ? price.text
                : `Total ${price.text}`}
        </p>
      </header>

      {price === 'not-offered' && (
        <p className="tryon__note" role="status">
          This shop doesn&apos;t offer this design. Try another shop&apos;s link.
        </p>
      )}
      {tenantFailed && (
        <p className="tryon__note" role="status">
          We couldn&apos;t load this shop. Check the link and try again.
        </p>
      )}

      {showInAppBanner && (
        <div className="tryon__banner" role="alert">
          <p>
            <strong>This browser can&apos;t open your camera.</strong> Open this page in Safari to try it on live.
          </p>
          <p className="tryon__banner-path">{inApp && inApp !== 'other' ? IN_APP_EXIT_PATH[inApp] : 'Open this page in your phone’s browser'}</p>
          <button className="primary-button tryon__banner-button" type="button" onClick={copyLink}>
            {copied ? 'Link copied' : 'Copy link'}
          </button>
        </div>
      )}
      {inApp && !cameraFailed && tracker.status.state !== 'live' && (
        <p className="tryon__note" role="status">
          You&apos;re in {inApp === 'instagram' ? 'Instagram' : inApp === 'tiktok' ? 'TikTok' : 'an app'}&apos;s browser — the camera
          may not work here. If it doesn&apos;t, {inApp !== 'other' ? IN_APP_EXIT_PATH[inApp].toLowerCase() : 'open this page in Safari'}.
        </p>
      )}

      <div className="tryon__stage">
        <video ref={videoRef} className="tryon__video" playsInline muted autoPlay aria-label="Camera preview" />
        {tracker.status.state === 'live' && (
          <TryOnCanvas videoRef={videoRef} resultRef={tracker.resultRef} uiRef={uiRef} debug={debug} maskView={maskView} />
        )}
        {tracker.status.state !== 'live' && <div className="tryon__stage-empty" aria-hidden="true" />}
      </div>

      <div className="tryon__controls">
        {tracker.status.state === 'idle' || tracker.status.state === 'loading-model' ? (
          <>
            <button className="primary-button" type="button" onClick={tracker.start}>
              Start camera
            </button>
            <p className="tryon__note">Nothing leaves your phone — the face tracking runs on-device.</p>
          </>
        ) : tracker.status.state === 'requesting' ? (
          <p className="tryon__note" role="status">Asking for the camera…</p>
        ) : tracker.status.state === 'live' ? (
          <>
            <p className="tryon__hint" role="status">{hint}</p>
            <button className="tryon__stop" type="button" onClick={tracker.stop}>
              Stop camera
            </button>
          </>
        ) : (
          <>
            <p className="tryon__note" role="alert">{tracker.status.message}</p>
            <button className="primary-button" type="button" onClick={tracker.start}>
              Try again
            </button>
          </>
        )}
      </div>

      <details className="tryon__debug" onToggle={(event) => setDebugOpen(event.currentTarget.open)}>
        <summary>Test readout</summary>
        <dl>
          <div><dt>tracker</dt><dd>@mediapipe/tasks-vision {TASKS_VISION_VERSION}</dd></div>
          <div><dt>fps median / p10</dt><dd>{tracker.fps ? `${tracker.fps.median.toFixed(1)} / ${tracker.fps.p10.toFixed(1)} (${tracker.fps.samples} frames, 10s window)` : '—'}</dd></div>
          <div><dt>smile ratio r</dt><dd>{uiSnapshot.r.toFixed(3)} (show ≥ {TRYON_TUNING.showSmileR} / hide ≤ {TRYON_TUNING.hideSmileR})</dd></div>
          <div><dt>lip gap</dt><dd>{uiSnapshot.gapPx.toFixed(1)} video px</dd></div>
          <div><dt>mouth open</dt><dd>{uiSnapshot.open01.toFixed(2)} (blendshape jawOpen {uiSnapshot.jawOpenBlendshape === null ? '—' : uiSnapshot.jawOpenBlendshape.toFixed(2)})</dd></div>
          <div><dt>mouthSmile L / R</dt><dd>{uiSnapshot.mouthSmileLeft === null ? '—' : uiSnapshot.mouthSmileLeft.toFixed(2)} / {uiSnapshot.mouthSmileRight === null ? '—' : uiSnapshot.mouthSmileRight.toFixed(2)}</dd></div>
          <div><dt>yaw</dt><dd>{uiSnapshot.yawDeg.toFixed(1)}°</dd></div>
          <div><dt>grillz state</dt><dd>{uiSnapshot.gateState}</dd></div>
          <div><dt>grillz visible</dt><dd>{uiSnapshot.visible ? 'yes' : 'no'}</dd></div>
          <div><dt>teeth segmenter</dt><dd>{uiSnapshot.segStatus}{uiSnapshot.segMs === null ? '' : ` · ${uiSnapshot.segMs.toFixed(0)} ms/run`}</dd></div>
          <div><dt>segmenter runs</dt><dd>{uiSnapshot.segRuns}</dd></div>
          <div><dt>teeth px (model)</dt><dd>{uiSnapshot.segTeethPx === null ? '—' : `${uiSnapshot.segTeethPx} (present ≥ ${TEETH_PRESENT_MIN_PX})`}</dd></div>
          <div><dt>teeth present</dt><dd>{uiSnapshot.teethPresence}</dd></div>
          <div><dt>teeth prior age</dt><dd>{uiSnapshot.priorAgeMs === null ? '—' : `${uiSnapshot.priorAgeMs.toFixed(0)} ms`}</dd></div>
          <div><dt>teeth colour</dt><dd>{uiSnapshot.colour === null ? '—' : `white ${uiSnapshot.colour.lRef.toFixed(2)} · pink cut ${uiSnapshot.colour.pinkT.toFixed(3)} · trust ${uiSnapshot.colour.chromaOn.toFixed(2)} · ${uiSnapshot.colour.samples} px`}</dd></div>
          <div><dt>mouth width</dt><dd>{uiSnapshot.mouthWidthPx.toFixed(0)} video px</dd></div>
          <div><dt>inner width</dt><dd>{uiSnapshot.innerWidthPx.toFixed(0)} video px</dd></div>
          <div><dt>browser</dt><dd>{typeof navigator === 'undefined' ? '—' : navigator.userAgent}</dd></div>
          {lastSession ? (
            <>
              <div><dt>last session</dt><dd>ended {Math.max(0, Math.round((Date.now() - lastSession.ts) / 1000))}s ago · uptime {(lastSession.uptimeMs / 1000).toFixed(0)}s · {lastSession.segRuns} seg runs ({lastSession.segBackend}) · gate {lastSession.gateState} · ctx lost {lastSession.contextLost}</dd></div>
              {lastSession.errors.length > 0 && (
                <div><dt>last errors</dt><dd>{lastSession.errors.join(' | ')}</dd></div>
              )}
            </>
          ) : (
            <div><dt>last session</dt><dd>none recent</dd></div>
          )}
        </dl>
      </details>
    </main>
  );
}
