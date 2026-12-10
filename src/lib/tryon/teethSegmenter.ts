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
};

type OrtModule = typeof import('onnxruntime-web/webgpu');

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

async function createSegmenter(): Promise<TeethSegmenter> {
    const ort: OrtModule = await import('onnxruntime-web/webgpu');
    ort.env.wasm.wasmPaths = ORT_WASM_CDN;
    const size = TEETH_MODEL.inputSize;
    let backend: 'webgpu' | 'wasm';
    let created: Awaited<ReturnType<typeof ort.InferenceSession.create>>;
    try {
      created = await ort.InferenceSession.create(TEETH_MODEL.url, { executionProviders: ['webgpu'] });
      backend = 'webgpu';
    } catch {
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
    return {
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
        const tensor = new ort.Tensor('float32', input, [1, 3, size, size]);
        const outputs = await created.run({ [inputName]: tensor });
        const logits = outputs[Object.keys(outputs)[0]].data as Float32Array;
        const { teeth, lips, teethPx } = argmaxMasks(logits, 8, size);
        return { teeth, lips, teethPx, ms: performance.now() - t0, atMs: performance.now() };
      },
      dispose: () => {
        if (disposed) return;
        disposed = true;
        void created.release();
      },
    };
}
