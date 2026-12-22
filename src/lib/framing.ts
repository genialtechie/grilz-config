import * as THREE from 'three';

// How the 3D set is framed: the viewer fills the screen with it, and the AI
// capture always uses one standard framing whatever the viewer is zoomed to.
// Sizes are the piece's (the teeth in their clear holder, src/components/three/redesign)
// at the scene's scale; a test keeps them true.

export const MODEL_SIZE = { width: 4.84, height: 2.41 };
/** How far the front of the holder stands in front of the model's centre (it renders biggest). */
export const FRONT_DEPTH = 2.05;
export const MODEL_CENTRE = new THREE.Vector3(0, 0, 0);
/** The viewer's lens (vertical field of view, degrees): the approved prototype's long lens, so the set isn't distorted by being close. */
export const CAMERA_FOV = 26;

/**
 * Camera distance at which the model takes up `fraction` of the canvas along
 * whichever axis runs out first (width on phones, height on wide screens).
 */
export function fitDistance(camera: THREE.PerspectiveCamera, width: number, height: number, fraction: number) {
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const aspect = width / Math.max(1, height);
  const forHeight = MODEL_SIZE.height / (2 * tan * fraction);
  const forWidth = MODEL_SIZE.width / (2 * tan * aspect * fraction);
  return Math.max(forHeight, forWidth) + FRONT_DEPTH;
}

/** The viewer's resting distance: the set fills most of the canvas. */
export const VIEW_FRACTION = 0.82;

/**
 * Where the camera looks, as a y offset from the model's centre, when the piece
 * is framed in a band of the canvas: `top`/`bottom` are the band's edges in canvas
 * px from the canvas top, `height` the canvas height, `span` the fit span and
 * `tan` tan(fov / 2). Positive moves the piece down the screen.
 *
 * - `center` (the creator): the piece sits in the middle of the band.
 * - `bottom` (the landing, phones): the piece sits just above the band's bottom
 *   edge, `gapPx` below it at most — so the gap to the caption under the canvas
 *   is a fixed small number instead of half the empty band.
 */
export function frameTargetYOffset({
  top,
  bottom,
  height,
  span,
  tan,
  anchor = 'center',
  gapPx = 24,
}: {
  top: number;
  bottom: number;
  height: number;
  span: number;
  tan: number;
  anchor?: 'center' | 'bottom';
  gapPx?: number;
}): number {
  const H = Math.max(1, height);
  if (anchor === 'bottom') {
    const modelHalfPx = (MODEL_SIZE.height * H) / (4 * span * tan);
    const centreY = bottom - gapPx - modelHalfPx;
    return ((centreY - H / 2) * 2 * span * tan) / H;
  }
  return (((top + bottom) / 2 - H / 2) * 2 * span * tan) / H;
}

/**
 * The capture framing is the builder's original one (camera 10 units out with
 * its original 44° lens, the crop below), so the AI photo starts from the same
 * composition it was tuned on, whatever the viewer is zoomed to. With another
 * lens the camera stands as far out as gives the same view.
 */
const CAPTURE_DISTANCE = 10;
const CAPTURE_LENS = 44;
const captureDistance = (camera: THREE.Camera) =>
  camera instanceof THREE.PerspectiveCamera
    ? (CAPTURE_DISTANCE * Math.tan(THREE.MathUtils.degToRad(CAPTURE_LENS / 2))) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    : CAPTURE_DISTANCE;

/** The square the capture crops from the middle of the canvas. */
export const captureSide = (width: number, height: number) => Math.min(height * 0.62, width * 0.95);

/**
 * The builder slides its view sideways to leave room for the panel. A capture isn't on that screen, so it is
 * taken without the slide (with it, the photo came out off centre with the set cut off). Returns the undo.
 */
export function withoutViewOffset(camera: THREE.Camera): () => void {
  if (!(camera instanceof THREE.PerspectiveCamera) || !camera.view?.enabled) return () => {};
  const { fullWidth, fullHeight, offsetX, offsetY, width, height } = camera.view;
  camera.clearViewOffset();
  return () => camera.setViewOffset(fullWidth, fullHeight, offsetX, offsetY, width, height);
}

/** Runs `draw` with the camera at the capture framing (the customer's angle kept), then puts it back. */
export function withCaptureFraming<T>(camera: THREE.Camera, draw: () => T): T {
  const position = camera.position.clone();
  const quaternion = camera.quaternion.clone();
  const direction = camera.getWorldDirection(new THREE.Vector3());
  const slideBack = withoutViewOffset(camera);
  camera.position.copy(MODEL_CENTRE).addScaledVector(direction, -captureDistance(camera));
  camera.lookAt(MODEL_CENTRE);
  camera.updateMatrixWorld();
  try {
    return draw();
  } finally {
    camera.position.copy(position);
    camera.quaternion.copy(quaternion);
    slideBack();
    camera.updateMatrixWorld();
  }
}
