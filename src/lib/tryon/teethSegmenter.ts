/**
 * Teeth segmenter runtime (BUILD_PLAN §2, no-training variant). ONNX
 * Runtime Web, WebGPU-first with WASM fallback, FP16 weights. The model
 * is the off-the-shelf EasyPortrait SegFormer-B0, used as-is — no
 * fine-tuning in this step, so no adapted weights exist and the
 * share-alike clause triggers nothing new (see TEETH_MODEL.license).
 *
 * Loading is LAZY: `loadTeethSegmenter` is called only once the camera is
 * live, so nobody downloads the 15 MB model (or the ORT runtime) for a
 * page they never start. If the session cannot be created on either
 * backend, the caller marks the segmenter unavailable and the try-on
 * behaves exactly as before — the segmenter is an enhancement, never a
 * gate on the existing feature.
 *
 * Input contract (measured, not assumed): the model is fed the FULL video
 * frame resized to 224x224 (squashed). Any crop breaks it — false teeth
 * on closed mouths at every margin tested (teeth-model/proof4-facecrop-*).
 * The weights file is structured so a fine-tuned replacement drops in
 * later with no code change: same URL, same input size, same classes.
 */

import { argmaxMasks, preprocessRgba, TEETH_MODEL } from './teethFit';
import { calibrateTeethColour, teethLipsProb, type TeethColour } from './teethGold';

/** Where ORT fetches its .wasm runtime files from. Pinned to the exact
 *  installed version — the files live on the jsDelivr CDN (same CDN the
 *  page already uses for the MediaPipe WASM). If this fetch fails, the
 *  session cannot start and the segmenter reports unavailable. */
const ORT_WASM_CDN = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';

export type TeethMaskResult = {
  /** Teeth mask, model coords (inputSize x inputSize), 1 = teeth. */
  teeth: Uint8Array;
  /** Lips mask, same grid, 1 = lips. */
  lips: Uint8Array;
  /** Teeth pixels in model coords (the presence signal's input). */
  teethPx: number;
  /** Soft [teeth, lips] probabilities, interleaved bytes, same grid —
   *  the gold shader's prior texture (SNAP_REF build). */
  prior: Uint8Array;
  /** Colour calibration from this run's own labels (null = not enough
   *  labelled teeth / lips to calibrate). */
  colour: TeethColour | null;
  /** Inference wall time, ms (excludes the video draw). */
  ms: number;
  /** performance.now() when the run finished. */
  atMs: number;
};

export type TeethSegmenter = {
  /** Which backend actually created the session ('webgpu' tried first). */
  backend: 'webgpu' | 'wasm';
  /** Run the segmenter on the current video frame. Throws on failure. */
  run: (video: HTMLVideoElement) => Promise<TeethMaskResult>;
  /** Release the session. Safe to call twice. */
  dispose: () => void;
  /** Runs completed (CRASH_FIX telemetry: the run count at a crash). */
  runs: number;
  /** Consecutive failed runs (the caller backs off after 3). */
  failures: number;
};

type OrtModule = typeof import('onnxruntime-web/webgpu');

/**
 * True on iOS Safari (iPhone / iPad / iPod, Safari engine, not Chrome
 * or Firefox on iOS). iPadOS in desktop mode reports a macOS UA and is
 * not caught — the try-on is a phone feature and the telemetry records
 * the backend, so that case is visible if it ever matters.
 */
function isIOSSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIOS = /iP(hone|ad|od)/.test(ua);
  const isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS/.test(ua);
  return isIOS && isSafari;
}

let loadPromise: Promise<TeethSegmenter> | null = null;

/**
 * Load the segmenter (memoised while it succeeds — the session is created
 * once per page). A failed load resets the memo so a later remount (stop /
 * start camera) retries instead of reusing the rejection: a transient
 * network blip on the 15 MB model fetch must not poison the session.
 * Throws when neither backend works; the caller catches that and reports
 * the segmenter unavailable.
 */
export function loadTeethSegmenter(): Promise<TeethSegmenter> {
  loadPromise ??= (async () => {
    try {
      return await createSegmenter();
    } catch (error) {
      loadPromise = null;
      throw error;
    }
  })();
  return loadPromise;
}

/**
 * Release the memoised loader (CRASH_FIX). The caller disposes the
 * session on unmount and calls this so a later remount creates a FRESH
 * session instead of reusing the disposed one — the old memo kept the
 * dead session, so stop/start camera silently killed the segmenter.
 */
export function releaseTeethSegmenter(): void {
  loadPromise = null;
}

async function createSegmenter(): Promise<TeethSegmenter> {
    const ort: OrtModule = await import('onnxruntime-web/webgpu');
    ort.env.wasm.wasmPaths = ORT_WASM_CDN;
    const size = TEETH_MODEL.inputSize;
    let backend: 'webgpu' | 'wasm';
    let created: Awaited<ReturnType<typeof ort.InferenceSession.create>>;
    // CRASH_FIX: iOS Safari runs the WASM backend, never WebGPU. The
    // Dec 11 phone tab died ("A problem repeatedly occurred", i.e.
    // iOS jetsam) ~5 s after the segmenter started, and the session
    // there almost certainly took the WebGPU path (tried first, and
    // Safari 18 supports it). On WebGPU, an undisposed output tensor
    // leaks a GPU buffer per run — and this code did not dispose them
    // (fixed below) — at the old 100 ms cadence that is up to ~22 MB/s
    // of GPU memory on unified-memory iOS. The WASM backend was
    // exonerated by direct test (185 runs, RSS flat, dispose on/off
    // identical), and the WebGPU leak could not be reproduced here
    // (SwiftShader runs one inference per ~20 s). The segmenter is
    // diagnostics-only now, so WASM at ~250 ms/run and a 500 ms cadence
    // costs nothing — and it removes the whole unproven WebGPU risk
    // class from the exact device that crashed. The telemetry records
    // the backend, so a future crash will say which backend it was.
    const useWebGpu = !isIOSSafari();
    if (useWebGpu) {
      try {
        created = await ort.InferenceSession.create(TEETH_MODEL.url, { executionProviders: ['webgpu'] });
        backend = 'webgpu';
      } catch {
        backend = 'wasm';
        created = await ort.InferenceSession.create(TEETH_MODEL.url, { executionProviders: ['wasm'] });
      }
    } else {
      backend = 'wasm';
      created = await ort.InferenceSession.create(TEETH_MODEL.url, { executionProviders: ['wasm'] });
    }
    const inputName = created.inputNames[0];
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Teeth segmenter: no 2d canvas context');
    let disposed = false;
    let runs = 0;
    let failures = 0;
    const segmenter: TeethSegmenter = {
      backend,
      run: async (video: HTMLVideoElement) => {
        if (disposed) throw new Error('Teeth segmenter disposed');
        if (!video.videoWidth || !video.videoHeight) throw new Error('Teeth segmenter: no video frame');
        const t0 = performance.now();
        // Full frame, squashed to 224x224 — the model expects this exact
        // framing (see the module note: crops break it).
        context.drawImage(video, 0, 0, size, size);
        const image = context.getImageData(0, 0, size, size);
        const input = preprocessRgba(image.data, size, size);
        // CRASH_FIX: the input tensor and every output tensor MUST be
        // disposed. onnxruntime-web has no finalizer — an undisposed
        // tensor leaks its WASM-heap / GPU allocation forever. At the
        // old 100 ms cadence that was ~2.2 MB per run (0.6 MB input +
        // 1.6 MB of 8-class logits), ~9 MB/s on WASM, ~22 MB/s on
        // WebGPU — and the Dec 11 phone tab died ("A problem repeatedly
        // occurred", i.e. iOS jetsam) ~5 s after the runs started.
        // The finally below disposes both, after the masks are computed
        // (the returned teeth/lips arrays are fresh copies, not views
        // into the disposed tensors).
        const tensor = new ort.Tensor('float32', input, [1, 3, size, size]);
        let outputs: Awaited<ReturnType<typeof created.run>> | null = null;
        try {
          outputs = await created.run({ [inputName]: tensor });
          const output = outputs[Object.keys(outputs)[0]];
          const logits = output.data as Float32Array;
          const { teeth, lips, teethPx } = argmaxMasks(logits, 8, size);
          // SNAP_REF build: the soft prior + the colour calibration are
          // computed here, from the logits and the model-input pixels,
          // BEFORE the finally below disposes the tensors. Both are fresh
          // arrays / plain numbers — nothing returned views a tensor.
          const prior = teethLipsProb(logits, 8, size);
          const colour = calibrateTeethColour(image.data, teeth, lips, size);
          runs++;
          failures = 0;
          return { teeth, lips, teethPx, prior, colour, ms: performance.now() - t0, atMs: performance.now() };
        } catch (error) {
          failures++;
          throw error;
        } finally {
          tensor.dispose();
          if (outputs) {
            for (const output of Object.values(outputs)) output.dispose();
          }
        }
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        void created.release();
      },
      get runs() {
        return runs;
      },
      get failures() {
        return failures;
      },
    };
    return segmenter;
  }
