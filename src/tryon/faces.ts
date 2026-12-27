import { FaceLandmarker } from '@mediapipe/tasks-vision';
import loader from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url';
import binary from '../../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url';
import model from './model/face_landmarker.task?url';
import { turnOf, type Face } from './track';

// Google's MediaPipe face mesh (Apache 2.0), served from our own site and run on the visitor's device.

let loading: Promise<FaceLandmarker> | null = null;
/** Downloads and starts the face finder once; a failed download can be tried again. */
export function faceFinder(): Promise<FaceLandmarker> {
  if (!loading) {
    const start = (delegate: 'GPU' | 'CPU') =>
      FaceLandmarker.createFromOptions(
        { wasmLoaderPath: loader, wasmBinaryPath: binary },
        { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', numFaces: 1, outputFacialTransformationMatrixes: true },
      );
    loading = start('GPU').catch(() => start('CPU'));
    loading.catch(() => (loading = null));
  }
  return loading;
}

let clock = 0;
export function findFace(finder: FaceLandmarker, frame: HTMLCanvasElement, now: number): Face | null {
  // The finder wants every time later than the last, across every camera and photo it sees.
  clock = Math.max(clock + 1, now);
  const found = finder.detectForVideo(frame, clock);
  if (!found.faceLandmarks[0] || !found.facialTransformationMatrixes[0]) return null;
  return { L: found.faceLandmarks[0].map((p) => [p.x * frame.width, p.y * frame.height, p.z * frame.width]), R: turnOf(found.facialTransformationMatrixes[0].data) };
}
