import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Download, ImagePlus, RotateCcw, Share, X } from 'lucide-react';
import { trackAnalyticsEvent } from '../lib/analytics';
import type { RenderSpec } from '../lib/renderSpec';
import type { Prompt } from './analyst';
import { LONGEST_VIDEO_MS, TryOnSession, videoType, type Shot } from './session';
import { paintDesign, type TeethSheet } from './teeth';
import { showsPart, wayOut } from './tryable';
import './tryOn.css';

export type TryOnDesign = { spec: RenderSpec; toothPhoto?: string | null };
type Trouble = 'blocked' | 'camera' | 'photo' | 'load';
type View = 'opening' | 'finding' | 'live' | 'trouble';
type Taken = Shot & { url: string; file: File };

const PROMPTS: Record<Prompt, [string, string]> = {
  wait: ['One second', 'Getting your set ready.'],
  face: ['Find your face', 'Hold the phone at eye level.'],
  closer: ['Come closer', 'Fill the frame with your face.'],
  straight: ['Look straight ahead', 'Then smile.'],
  smile: ['Big smile', 'Show your top teeth, with a small gap to the bottom ones.'],
  bigger: ['Bigger smile', 'Lift your top lip so we can see the whole tooth.'],
  hold: ['Hold it', ''],
};
const TROUBLES: Record<Trouble, [string, string]> = {
  blocked: ['Your camera is blocked', 'Allow it in your browser’s settings and try again, or use a photo.'],
  camera: ['Your camera didn’t start', 'Open this page in Safari or Chrome, or use a photo.'],
  photo: ['We couldn’t see your top teeth', 'Use a photo where you face the camera with a big smile.'],
  load: ['That didn’t load', 'Check your connection and try again.'],
};

const isIPhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** Their own design on their own teeth, live; a photo or a video of it to share. Nothing here is sent to us. */
export function TryOn({ design, signature, onClose }: { design: TryOnDesign; signature: string; onClose: () => void }) {
  const [view, setView] = useState<View>('opening');
  const [prompt, setPrompt] = useState<Prompt>('wait');
  const [trouble, setTrouble] = useState<Trouble>('camera');
  const [fromPhoto, setFromPhoto] = useState(false);
  const [filming, setFilming] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [taken, setTaken] = useState<Taken | null>(null);
  const [message, setMessage] = useState('');
  const [hint, setHint] = useState('');

  const video = useRef<HTMLVideoElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const session = useRef<TryOnSession | null>(null);
  const sheet = useRef<Promise<TeethSheet> | null>(null);
  const stopFilm = useRef<(() => void) | null>(null);
  const fingers = useRef(new Map<number, [number, number]>());
  const opened = useRef(0);

  const failed = useCallback((why: Trouble, detail?: string) => {
    trackAnalyticsEvent('creator_tryon_failed', { why, detail });
    setTrouble(why);
    setView('trouble');
  }, []);

  /** The design's teeth, drawn once and put on the session. */
  const dress = useCallback(async () => {
    sheet.current ??= paintDesign(design);
    sheet.current.catch(() => (sheet.current = null));
    session.current?.wear(await sheet.current);
  }, [design]);

  const camera = useCallback(async () => {
    setFromPhoto(false);
    setPrompt('wait');
    setView('finding');
    if (!navigator.mediaDevices?.getUserMedia) return failed('camera', 'none');
    try {
      await Promise.all([session.current?.startCamera(), dress()]);
    } catch (error) {
      const name = (error as Error)?.name ?? '';
      if (name === 'AbortError') return;
      failed(name === 'NotAllowedError' ? 'blocked' : ['NotFoundError', 'NotReadableError', 'OverconstrainedError', 'SecurityError'].includes(name) ? 'camera' : 'load', name);
    }
  }, [dress, failed]);

  useEffect(() => {
    opened.current = performance.now();
    trackAnalyticsEvent('creator_tryon_opened', {});
    try {
      const current = new TryOnSession(video.current!, signature, {
        onPrompt: setPrompt,
        onFitted: () => {
          trackAnalyticsEvent('creator_tryon_fitted', { seconds: Math.round((performance.now() - opened.current) / 1000) });
          setView('live');
        },
      });
      session.current = current;
      stage.current?.append(current.canvas);
      void camera();
      return () => {
        session.current = null;
        current.close();
        current.canvas.remove();
      };
    } catch {
      failed('load', 'webgl');
    }
  }, [camera, failed, signature]);

  // The builder behind stays out of the way of the keyboard; focus goes back where it was.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [onClose]);
  // A phone pauses the camera while another app is up.
  useEffect(() => {
    const back = () => {
      if (!document.hidden && video.current?.srcObject) void video.current.play().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, []);

  useEffect(() => {
    if (view !== 'live') return;
    setHint(showsPart(design.spec) ? 'This shows your top front six. The shop gets your whole set.' : fromPhoto ? 'Drag if they need a nudge.' : 'Turn your head slowly. Drag if they need a nudge.');
    const timer = window.setTimeout(() => setHint(''), 5000);
    return () => window.clearTimeout(timer);
  }, [view, fromPhoto, design.spec]);

  useEffect(() => {
    if (!filming) return;
    const start = performance.now();
    setSeconds(0);
    const timer = window.setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 200);
    return () => window.clearInterval(timer);
  }, [filming]);

  useEffect(() => () => void (taken && URL.revokeObjectURL(taken.url)), [taken]);

  const keep = (shot: Shot) => {
    const type = shot.blob.type.split(';')[0];
    const file = new File([shot.blob], `my-grillz.${type === 'image/jpeg' ? 'jpg' : type.slice(6)}`, { type });
    trackAnalyticsEvent('creator_tryon_taken', { kind: shot.kind, ...session.current?.pace() });
    setMessage('');
    setTaken({ ...shot, file, url: URL.createObjectURL(file) });
  };
  const shoot = () => session.current?.takePhoto().then(keep, () => setHint('That didn’t work. Try again.'));
  const film = () => {
    if (filming) return stopFilm.current?.();
    if (!session.current) return;
    try {
      const { done, stop } = session.current.film();
      stopFilm.current = stop;
      setFilming(true);
      void done
        .then(keep, () => setHint('The video didn’t save. Try again, or take a photo.'))
        .finally(() => setFilming(false));
    } catch {
      setHint('This browser can’t film. Take a photo instead.');
    }
  };

  const fromFile = async (file: File | undefined) => {
    if (!file || !session.current) return;
    setFromPhoto(true);
    setPrompt('wait');
    setView('finding');
    const photo = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
    if (!photo) return failed('photo', 'unreadable');
    try {
      const [found] = await Promise.all([session.current.openPhoto(photo), dress()]);
      if (!found) failed('photo', 'no-teeth');
    } catch {
      failed('load', 'photo');
    }
  };

  const again = () => {
    setFilming(false);
    if (fromPhoto) picker.current?.click();
    else {
      session.current?.refit();
      setView('finding');
    }
  };

  // ---------- taking it away ----------
  const out = taken ? wayOut(Boolean(navigator.canShare?.({ files: [taken.file] })), isIPhone()) : 'save';
  const share = async () => {
    if (!taken) return;
    try {
      // The file alone: with words or a link beside it, Instagram drops out of the phone's list.
      await navigator.share({ files: [taken.file] });
      trackAnalyticsEvent('creator_tryon_shared', { kind: taken.kind, how: 'sheet' });
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') setMessage(`Couldn’t open sharing. Press and hold the ${taken.kind} to save it.`);
    }
  };
  const save = () => {
    if (!taken) return;
    const link = document.createElement('a');
    link.href = taken.url;
    link.download = taken.file.name;
    link.click();
    trackAnalyticsEvent('creator_tryon_shared', { kind: taken.kind, how: 'save' });
    setMessage('Saved to your downloads.');
  };

  // ---------- one finger moves the set, two resize it ----------
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (view !== 'live') return;
    fingers.current.set(event.pointerId, [event.clientX, event.clientY]);
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const up = (event: PointerEvent<HTMLDivElement>) => fingers.current.delete(event.pointerId);
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const from = fingers.current.get(event.pointerId);
    const canvas = session.current?.canvas;
    if (!from || !canvas || view !== 'live') return;
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const was = Math.hypot(from[0] - other[0], from[1] - other[1]);
      session.current?.pinch(Math.hypot(event.clientX - other[0], event.clientY - other[1]) / Math.max(20, was));
    } else {
      const shown = canvas.getBoundingClientRect();
      const fit = getComputedStyle(canvas).objectFit === 'cover' ? Math.max : Math.min;
      const s = fit(shown.width / canvas.width, shown.height / canvas.height);
      session.current?.nudge(((event.clientX - from[0]) / s) * (fromPhoto ? 1 : -1), (event.clientY - from[1]) / s);
    }
    fingers.current.set(event.pointerId, [event.clientX, event.clientY]);
  };

  const [title, detail] = PROMPTS[prompt];
  const canFilm = !fromPhoto && videoType() !== null;
  return createPortal(
    // ph-no-capture and mp-block keep the session recordings off this screen: their face is theirs.
    <div className="tryon ph-no-capture mp-block" role="dialog" aria-modal="true" aria-label="Your grillz on your teeth" ref={panel} tabIndex={-1}>
      <video ref={video} className="tryon-source" playsInline muted aria-hidden />
      <div className={`tryon-stage${fromPhoto ? '' : ' mirrored'}`} ref={stage} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          void fromFile(event.target.files?.[0]);
          event.target.value = '';
        }}
      />

      {!taken && (view === 'opening' || view === 'finding') && (
        <div className="tryon-foot">
          <div className="tryon-say" role="status">
            <strong>{title}</strong>
            <span>{detail}</span>
          </div>
          <p className="tryon-private">Your camera stays on this device. We never save or upload your face.</p>
          <button type="button" className="tryon-link" onClick={() => picker.current?.click()}>
            <ImagePlus size={16} aria-hidden /> Use a photo instead
          </button>
        </div>
      )}

      {!taken && view === 'trouble' && (
        <div className="tryon-trouble" role="alert">
          <strong>{TROUBLES[trouble][0]}</strong>
          <span>{TROUBLES[trouble][1]}</span>
          <button type="button" className="tryon-main" onClick={() => (trouble === 'photo' ? picker.current?.click() : void camera())}>
            {trouble === 'photo' ? 'Pick another photo' : 'Try again'}
          </button>
          <button type="button" className="tryon-side" onClick={() => (trouble === 'photo' ? void camera() : picker.current?.click())}>
            {trouble === 'photo' ? 'Use my camera' : 'Use a photo'}
          </button>
        </div>
      )}

      {!taken && view === 'live' && (
        <div className="tryon-foot">
          <p className="tryon-hint" role="status">
            {filming ? `0:${String(seconds).padStart(2, '0')} of 0:${LONGEST_VIDEO_MS / 1000}` : hint}
          </p>
          <div className="tryon-row">
            {!filming && (
              <button type="button" className="tryon-round" onClick={again} aria-label={fromPhoto ? 'Use another photo' : 'Fit them again'}>
                <RotateCcw size={20} aria-hidden />
              </button>
            )}
            {!filming && (
              <button type="button" className="tryon-main" onClick={() => void shoot()}>
                {fromPhoto ? 'Use this photo' : 'Photo'}
              </button>
            )}
            {canFilm && (
              <button type="button" className={filming ? 'tryon-main filming' : 'tryon-main'} onClick={film}>
                {filming ? 'Stop' : 'Video'}
              </button>
            )}
          </div>
        </div>
      )}

      {taken && (
        <div className="tryon-taken">
          <div className="tryon-shot">{taken.kind === 'photo' ? <img src={taken.url} alt="You wearing the grillz you designed" /> : <video src={taken.url} autoPlay loop muted playsInline aria-label="You wearing the grillz you designed" />}</div>
          <p className="tryon-hint" role="status">
            {message || (out === 'sheet' ? 'Instagram, TikTok, Snapchat, Messages or your camera roll.' : out === 'both' ? 'Instagram, TikTok, Snapchat, Messages and more.' : 'Save it, then post it anywhere.')}
          </p>
          <div className="tryon-row">
            <button type="button" className="tryon-round" onClick={() => setTaken(null)} aria-label="Take another">
              <RotateCcw size={20} aria-hidden />
            </button>
            {out === 'both' && (
              <button type="button" className="tryon-side" onClick={save}>
                <Download size={18} aria-hidden /> Save
              </button>
            )}
            <button type="button" className="tryon-main" onClick={out === 'save' ? save : () => void share()}>
              {out === 'save' ? <Download size={18} aria-hidden /> : <Share size={18} aria-hidden />}
              {out === 'save' ? 'Save' : out === 'sheet' ? 'Share or save' : 'Share'}
            </button>
          </div>
        </div>
      )}

      <button type="button" className="tryon-round tryon-close" onClick={onClose} aria-label="Close the camera">
        <X size={20} aria-hidden />
      </button>
    </div>,
    document.body,
  );
}

export default TryOn;
