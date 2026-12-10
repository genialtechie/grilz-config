import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { FaceLandmarker, FilesetResolver, type FaceLandmarkerResult } from '@mediapipe/tasks-vision';

/**
 * Camera + MediaPipe Face Landmarker wiring (SPIKE_PLAN §5.2). The hook owns
 * the camera stream and the detection loop; the page owns the <video>
 * element and the UI states; the canvas reads the latest result from
 * `resultRef` every frame (no React state churn per frame).
 *
 * The one hard rule lives in `start()`: `getUserMedia` is called
 * SYNCHRONOUSLY inside the tap handler, with no await before it — no
 * enumerateDevices, no model load, no permission query first. Awaiting
 * anything first spends the user activation WebKit needs to show the prompt
 * at all, and Safari then never prompts. The landmarker model loads in
 * parallel, on mount, before any tap.
 */

// Pinned per the plan — do NOT float @latest, do NOT take a 1.x line
// without reading its changelog.
export const TASKS_VISION_VERSION = '0.10.32';
const WASM_PATH = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
const MODEL_PATH =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/** Detection runs on a downscaled frame ~640px wide (SPIKE_PLAN §5.2). */
const TRACK_WIDTH = 640;

export type TrackerStatus =
  | { state: 'idle' }
  | { state: 'loading-model' }
  | { state: 'requesting' }
  | { state: 'live' }
  | { state: 'denied'; errorName: string; message: string }
  | { state: 'unsupported'; message: string };

export type LatestResult = {
  result: FaceLandmarkerResult;
  videoWidth: number;
  videoHeight: number;
  atMs: number;
};

export type FpsStats = { median: number; p10: number; samples: number };

export type FaceTracker = {
  status: TrackerStatus;
  /** Latest detection, written every frame — read from a ref, never state. */
  resultRef: RefObject<LatestResult | null>;
  /** Rolling fps over the last 10s of detections, refreshed ~1/s. */
  fps: FpsStats | null;
  mediaDevicesPresent: boolean;
  /** Call ONLY from a tap handler. See the WebKit note above. */
  start: () => void;
  stop: () => void;
};

let landmarkerPromise: Promise<FaceLandmarker> | null = null;
function loadLandmarker(): Promise<FaceLandmarker> {
  landmarkerPromise ??= (async () => {
    const vision = await FilesetResolver.forVisionTasks(WASM_PATH);
    return FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_PATH, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
      minFaceDetectionConfidence: 0.5,
    });
  })();
  return landmarkerPromise;
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((p / 100) * sorted.length)));
  return sorted[index];
}

export function useFaceTracker(videoRef: RefObject<HTMLVideoElement | null>): FaceTracker {
  const [status, setStatus] = useState<TrackerStatus>({ state: 'idle' });
  const [fps, setFps] = useState<FpsStats | null>(null);
  const resultRef = useRef<LatestResult | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef(0);
  const runningRef = useRef(false);
  const frameTimesRef = useRef<number[]>([]);
  const lastTimestampRef = useRef(-1);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const mediaDevicesPresent =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  // The model loads in parallel, on mount, before any tap — so the tap only
  // has to ask for the camera.
  useEffect(() => {
    let cancelled = false;
    setStatus((current) => (current.state === 'idle' ? { state: 'loading-model' } : current));
    void loadLandmarker().then(
      () => {
        if (!cancelled) setStatus((current) => (current.state === 'loading-model' ? { state: 'idle' } : current));
      },
      () => {
        if (!cancelled)
          setStatus({ state: 'unsupported', message: 'The face tracker could not load. Check the connection and reload.' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const stopLoop = useCallback(() => {
    runningRef.current = false;
    cancelAnimationFrame(rafRef.current);
  }, []);

  // The detection loop: video → downscaled offscreen canvas → landmarker.
  const startLoop = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    let landmarker: FaceLandmarker;
    try {
      landmarker = await loadLandmarker();
    } catch {
      setStatus({ state: 'unsupported', message: 'The face tracker could not load. Check the connection and reload.' });
      return;
    }
    if (!runningRef.current) return;
    const canvas = (offscreenRef.current ??= document.createElement('canvas'));
    const tick = () => {
      if (!runningRef.current) return;
      rafRef.current = requestAnimationFrame(tick);
      const videoEl = videoRef.current;
      if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth) return;
      if (canvas.width !== TRACK_WIDTH) {
        canvas.width = TRACK_WIDTH;
        canvas.height = Math.max(1, Math.round((TRACK_WIDTH * videoEl.videoHeight) / videoEl.videoWidth));
      }
      const context = canvas.getContext('2d');
      if (!context) return;
      context.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      // detectForVideo needs strictly increasing timestamps; the video clock
      // is the source, and a repeated timestamp is skipped, never forced.
      const timestampMs = videoEl.currentTime * 1000;
      if (timestampMs <= lastTimestampRef.current) return;
      lastTimestampRef.current = timestampMs;
      let result: FaceLandmarkerResult;
      try {
        result = landmarker.detectForVideo(canvas, timestampMs);
      } catch {
        return;
      }
      const now = performance.now();
      resultRef.current = { result, videoWidth: videoEl.videoWidth, videoHeight: videoEl.videoHeight, atMs: now };
      const times = frameTimesRef.current;
      times.push(now);
      while (times.length && times[0] < now - 10_000) times.shift();
    };
    rafRef.current = requestAnimationFrame(tick);
    setStatus({ state: 'live' });
  }, [videoRef]);

  // Refresh the fps readout ~1/s from the rolling 10s window.
  useEffect(() => {
    if (status.state !== 'live') return;
    const timer = window.setInterval(() => {
      const times = frameTimesRef.current;
      const gaps: number[] = [];
      for (let i = 1; i < times.length; i++) gaps.push(times[i] - times[i - 1]);
      if (gaps.length < 5) {
        setFps(null);
        return;
      }
      const perFrameFps = gaps.map((gap) => 1000 / gap).sort((a, b) => a - b);
      setFps({ median: percentile(perFrameFps, 50), p10: percentile(perFrameFps, 10), samples: perFrameFps.length });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status.state]);

  const start = useCallback(() => {
    if (!mediaDevicesPresent) {
      setStatus({ state: 'unsupported', message: 'This browser cannot open a camera.' });
      return;
    }
    // No await before this line — see the module note (WebKit gotcha).
    const streamPromise = navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    setStatus({ state: 'requesting' });
    void streamPromise.then(
      (stream) => {
        const video = videoRef.current;
        if (!video) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        video.srcObject = stream;
        runningRef.current = true;
        void video.play().catch(() => {
          // Autoplay is best-effort; the loop still runs once frames arrive.
        });
        void startLoop();
      },
      (error: unknown) => {
        const name = error instanceof DOMException ? error.name : 'UnknownError';
        const message =
          name === 'NotAllowedError'
            ? 'Camera access was denied. Allow the camera in the browser prompt, then try again.'
            : name === 'NotFoundError'
              ? 'No camera was found on this device.'
              : name === 'SecurityError'
                ? 'The camera needs a secure (https) page. Open this link in Safari.'
                : 'The camera could not start.';
        setStatus({ state: 'denied', errorName: name, message });
      },
    );
  }, [mediaDevicesPresent, startLoop, videoRef]);

  const stop = useCallback(() => {
    stopLoop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    resultRef.current = null;
    const video = videoRef.current;
    if (video) video.srcObject = null;
    setStatus({ state: 'idle' });
  }, [stopLoop, videoRef]);

  useEffect(
    () => () => {
      stopLoop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [stopLoop],
  );

  return { status, resultRef, fps, mediaDevicesPresent, start, stop };
}
