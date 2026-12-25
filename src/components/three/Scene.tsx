import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type RootState } from '@react-three/fiber';
import { OrbitControls, PerspectiveCamera, Stats } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import GrillzModel from './GrillzModel';
import { GlowPass } from './GlowPass';
import type { CloseUp, Frame, SceneProps, ViewRequest } from '../../lib/types';
import { ViewerPoster } from '../ViewerPoster';
import { BAND_FILL } from '../../lib/poster';
import { CAMERA_FOV, fitDistance, frameTargetYOffset, FRONT_DEPTH, MODEL_CENTRE, MODEL_SIZE, VIEW_FRACTION } from '../../lib/framing';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The creator's opening swing, seconds (the landing passes 0: no swing, so the
 * framing is the same whenever a screenshot — or a customer — looks at it). */
const SWING_SECONDS = 7;
/**
 * The bands of the canvas the controls sit over, as shares of its height: the
 * tooth count and view buttons along the top, the tip (and on phones the edge
 * of the options sheet) along the bottom. The teeth are framed between them.
 * The phone/desktop split follows the caller's own breakpoint (`overlayBreakpoint`,
 * default 899): v1's builder still treats 861–899px as desktop, like the rest
 * of its layout, so it passes 860 and keeps its old framing there.
 */
const overlays = (breakpoint = 899) =>
  typeof window !== 'undefined' && window.matchMedia(`(max-width: ${breakpoint}px)`).matches ? { top: 0.12, bottom: 0.2 } : { top: 0.08, bottom: 0.08 };
/** With a frame (the creator), the share of the free area the piece fills, as in the Grill Creator Lab. */
const FRAME_FILL = BAND_FILL;
/** Front, left and right: how far round the side views turn (radians from the front). */
const SIDE_TURN = 1.05;
/** Waits for the opening still to fade before the camera moves in on the teeth, so the two never disagree on screen. */
const POSTER_FADE_MS = 360;

/** The pixel ratio cap: a phone's screen is dense but its GPU is not. Chosen once, so the canvas is never resized mid-use. */
const pixelCap = () => (typeof window !== 'undefined' && (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 900) ? 1.5 : 1.75);

// Scratch objects for the camera glide (it runs every frame).
const _spherical = new THREE.Spherical();
const _offset = new THREE.Vector3();

const toothName = (index: number) => `${index < 16 ? 'top' : 'bottom'}_teeth${String((index % 16) + 1).padStart(3, '0')}`;

/** The box round some teeth, in world space (null when none are in the scene yet). */
function teethBox(scene: THREE.Object3D, teeth: readonly number[]): THREE.Box3 | null {
  const box = new THREE.Box3();
  teeth.forEach((index) => {
    const mesh = scene.getObjectByName(toothName(index));
    if (mesh) box.expandByObject(mesh);
  });
  return box.isEmpty() ? null : box;
}

/** Camera distance at which a box fills `fraction` of the canvas along whichever axis runs out first. */
function boxDistance(camera: THREE.PerspectiveCamera, width: number, height: number, box: THREE.Box3, fraction: number) {
  const size = box.getSize(new THREE.Vector3());
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const aspect = width / Math.max(1, height);
  return Math.max(size.y / (2 * tan * fraction), size.x / (2 * tan * aspect * fraction)) + size.z / 2;
}

type Goal = { target: THREE.Vector3; distance: number; azimuth?: number; polar?: number };

/** The shortest turn from one angle to another. */
const turn = (from: number, to: number) => {
  const difference = (to - from) % (Math.PI * 2);
  return difference > Math.PI ? difference - Math.PI * 2 : difference < -Math.PI ? difference + Math.PI * 2 : difference;
};

/**
 * The camera: opens on the framing the still was taken at (so the still and the
 * model line up), then settles on the whole piece (the teeth in their clear holder,
 * as in the approved redesign), fitted between the controls.
 * It glides in to a tapped tooth, to the teeth an option changes (`closeUp`),
 * and to a fixed view (`view`), and back. Glides keep the angle the customer
 * looks from unless a view or close-up turns it. Any drag or pinch hands control
 * back. A short slow swing plays once the model is on screen (`started`) so the
 * metal catches the light. The canvas only draws while something moves.
 */
function Rig({
  focus,
  started,
  closeUp,
  view,
  onUserControl,
  frame,
  swingSeconds = SWING_SECONDS,
  homeAnchor = 'center',
  homeGapPx = 24,
  overlayBreakpoint = 899,
  designKey,
}: {
  focus: THREE.Vector3 | null;
  started: boolean;
  closeUp?: CloseUp | null;
  view?: ViewRequest | null;
  onUserControl?: () => void;
  frame?: Frame | null;
  /** Seconds of opening swing; 0 means the camera never swings (the landing). */
  swingSeconds?: number;
  /** Where the piece sits in its frame band: centred (the creator and the landing). */
  homeAnchor?: 'center' | 'bottom';
  /** With `bottom`, the gap left under the piece, in canvas px. */
  homeGapPx?: number;
  /** The viewport width at or below which the fallback framing treats the
   * canvas as a phone (v1 passes 860, matching the rest of its layout). */
  overlayBreakpoint?: number;
  /** What the piece shows (the landing's showcase build): a change asks for a
   * frame outright, so a new design can never sit undrawn behind the old one. */
  designKey?: string;
}) {
  const controls = useRef<OrbitControlsImpl | null>(null);
  const { camera, size, invalidate, scene } = useThree();
  const perspective = camera as THREE.PerspectiveCamera;
  const rest = fitDistance(perspective, size.width, size.height, VIEW_FRACTION);
  const swing = useRef({ until: reducedMotion() ? 0 : -1, base: 0 });
  const goal = useRef<Goal | null>(null);

  // Home: the whole piece filling the clear band between the controls, once the model is drawn and the still has gone.
  // With a frame (the creator) it opens already in the band: the still, if any, lies there too, so
  // the model never has to move once drawn. Without one (the landing, the old builder) it opens at
  // rest, framed as the still was, and glides to home once the still has gone.
  const hasFrame = Boolean(frame);
  const inPlace = useRef(hasFrame);
  const [settled, setSettled] = useState(hasFrame);
  useEffect(() => {
    if (!started || settled) return;
    const timer = window.setTimeout(() => setSettled(true), POSTER_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [started, settled]);
  // The frame arrived before the model was drawn: nothing is on screen yet, so open in the band too.
  useEffect(() => {
    if (hasFrame && !started && !settled) {
      inPlace.current = true;
      setSettled(true);
    }
  }, [hasFrame, started, settled]);
  const frameTop = frame?.top;
  const frameBottom = frame?.bottom;
  const frameLeft = frame?.left;
  const frameRight = frame?.right;
  const home = useMemo<Goal>(() => {
    if (!settled) return { target: MODEL_CENTRE.clone(), distance: rest };
    if (frameTop !== undefined && frameBottom !== undefined && frameLeft !== undefined && frameRight !== undefined) {
      // The creator: fill the free area (above the panel on a phone, beside it on a computer). Its
      // height sets the distance with the canvas's; sideways, the view is shifted (see the frame below).
      const tan = Math.tan(THREE.MathUtils.degToRad(perspective.fov / 2));
      const aspect = size.width / Math.max(1, size.height);
      const H = Math.max(1, size.height);
      const W = Math.max(1, size.width);
      const top = Math.max(0, frameTop / H);
      const bottom = Math.max(0, 1 - frameBottom / H);
      const clearH = Math.max(0.15, 1 - top - bottom);
      const clearW = Math.max(0.2, (frameRight - frameLeft) / W);
      const span = Math.max(MODEL_SIZE.height / (2 * tan * clearH * FRAME_FILL), MODEL_SIZE.width / (2 * tan * aspect * clearW * FRAME_FILL));
      const target = MODEL_CENTRE.clone();
      target.y += frameTargetYOffset({ top: frameTop, bottom: frameBottom, height: H, span, tan, anchor: homeAnchor, gapPx: homeGapPx });
      return { target, distance: span + FRONT_DEPTH };
    }
    // Fit the whole piece to the clear band between the controls (its height, the canvas's full width)...
    const { top, bottom } = overlays(overlayBreakpoint);
    const clear = 1 - top - bottom;
    const tan = Math.tan(THREE.MathUtils.degToRad(perspective.fov / 2));
    const aspect = size.width / Math.max(1, size.height);
    const span = Math.max(MODEL_SIZE.height / (2 * tan * clear * VIEW_FRACTION), MODEL_SIZE.width / (2 * tan * aspect * VIEW_FRACTION));
    // ...and centre it in that band: aim below the piece by as much as the band sits above the canvas's middle.
    const target = MODEL_CENTRE.clone();
    target.y -= (bottom - top) * span * tan;
    return { target, distance: span + FRONT_DEPTH };
  }, [settled, rest, perspective, size.width, size.height, frameTop, frameBottom, frameLeft, frameRight, homeAnchor, homeGapPx, overlayBreakpoint]);

  // Sideways, the piece is centred in the free area by shifting the view, so it still turns about its middle.
  const shiftGoal = frameLeft !== undefined && frameRight !== undefined ? size.width / 2 - (frameLeft + frameRight) / 2 : 0;
  const shift = useRef(inPlace.current ? shiftGoal : 0);

  // The opening framing, on load and whenever the canvas changes size, before the model is drawn.
  useEffect(() => {
    if (settled) return;
    const direction = camera.position.clone().sub(controls.current?.target ?? MODEL_CENTRE).normalize();
    if (!Number.isFinite(direction.x) || direction.lengthSq() === 0) direction.set(0, 0, 1);
    camera.position.copy(MODEL_CENTRE).addScaledVector(direction, rest);
    controls.current?.target.copy(MODEL_CENTRE);
    controls.current?.update();
    invalidate();
  }, [camera, rest, invalidate, settled]);

  // Opening in place: put the camera at home at once, so the first drawn frame is already in the band.
  const snapped = useRef(false);
  useEffect(() => {
    if (!settled || !inPlace.current || snapped.current) return;
    snapped.current = true;
    shift.current = shiftGoal;
    const direction = camera.position.clone().sub(controls.current?.target ?? MODEL_CENTRE).normalize();
    if (!Number.isFinite(direction.x) || direction.lengthSq() === 0) direction.set(0, 0, 1);
    camera.position.copy(home.target).addScaledVector(direction, home.distance);
    controls.current?.target.copy(home.target);
    controls.current?.update();
    if (Math.abs(shift.current) >= 0.5) perspective.setViewOffset(size.width, size.height, Math.round(shift.current), 0, size.width, size.height);
    invalidate();
  }, [settled, home, shiftGoal, camera, perspective, size.width, size.height, invalidate]);

  // Glide to home when it changes (the set changed, the canvas resized), unless looking closer.
  const looking = useRef<'home' | 'focus' | 'closeUp'>('home');
  useEffect(() => {
    if (!settled || looking.current !== 'home') return;
    goal.current = { ...home, target: home.target.clone() };
    invalidate();
  }, [home, settled, invalidate]);

  // A tapped tooth: glide in towards it. Nothing tapped: glide back out.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    looking.current = focus ? 'focus' : 'home';
    goal.current = focus ? { target: focus.clone(), distance: home.distance * 0.5 } : { ...home, target: home.target.clone() };
    swing.current.until = 0;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, invalidate]);

  // An option that shows at close range (stones, settings, fangs): glide in on the teeth it changes, and back.
  const hadCloseUp = useRef(false);
  useEffect(() => {
    if (!closeUp) {
      if (hadCloseUp.current) {
        hadCloseUp.current = false;
        looking.current = 'home';
        goal.current = { ...home, target: home.target.clone() };
        invalidate();
      }
      return;
    }
    const box = teethBox(scene, closeUp.teeth);
    if (!box) return;
    hadCloseUp.current = true;
    looking.current = 'closeUp';
    const target = box.getCenter(new THREE.Vector3());
    const distance = Math.max(home.distance * 0.3, boxDistance(perspective, size.width, size.height, box, closeUp.fill));
    // Turning to a tooth: look at it from straight out of the arch.
    const azimuth = closeUp.turn ? Math.atan2(target.x, target.z + 1.2) * 1.15 : undefined;
    goal.current = { target, distance, azimuth };
    swing.current.until = 0;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeUp, invalidate]);

  // Front, left or right, at the current framing.
  useEffect(() => {
    if (!view) return;
    const azimuth = view.side === 'front' ? 0 : view.side === 'left' ? -SIDE_TURN : SIDE_TURN;
    const current = goal.current ?? { target: controls.current?.target.clone() ?? home.target.clone(), distance: camera.position.distanceTo(controls.current?.target ?? home.target) };
    goal.current = { target: current.target.clone(), distance: current.distance, azimuth, polar: Math.PI / 2 };
    swing.current.until = 0;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, invalidate]);

  // The model has just appeared: draw, so the swing begins.
  useEffect(() => {
    if (started) invalidate();
  }, [started, invalidate]);

  // The design changed (the landing's showcase turned): draw a frame for the
  // new design. GrillzModel's dressing already asks for one when the teeth
  // change, but with frameloop="demand" a missed invalidate leaves the old
  // piece on screen behind the new caption — so ask here too, explicitly.
  // (Skipped while the model is still loading: `started` covers that draw.)
  const firstDesign = useRef(true);
  useEffect(() => {
    if (firstDesign.current) {
      firstDesign.current = false;
      return;
    }
    if (designKey !== undefined) invalidate();
  }, [designKey, invalidate]);

  useFrame((state, delta) => {
    const orbit = controls.current;
    if (!orbit) return;
    let moving = false;

    // The opening swing: the view eases side to side, then settles. With
    // swingSeconds 0 (the landing) it never starts.
    const now = state.clock.elapsedTime;
    if (swingSeconds > 0 && swing.current.until === -1 && started) swing.current = { until: now + swingSeconds, base: orbit.getAzimuthalAngle() };
    if (swing.current.until > now) {
      const t = swingSeconds - (swing.current.until - now);
      const fade = Math.min(1, t / 1.5) * Math.min(1, (swing.current.until - now) / 1.5);
      orbit.setAzimuthalAngle(swing.current.base + Math.sin(t * 0.9) * 0.38 * fade);
      moving = true;
    }

    if (goal.current) {
      const g = goal.current;
      // Reduced motion: arrive at once.
      const ease = reducedMotion() ? 1 : 1 - Math.exp(-delta * 6);
      const spherical = _spherical.setFromVector3(_offset.copy(camera.position).sub(orbit.target));
      orbit.target.lerp(g.target, ease);
      spherical.radius = THREE.MathUtils.lerp(spherical.radius, g.distance, ease);
      if (g.azimuth !== undefined) spherical.theta += turn(spherical.theta, g.azimuth) * ease;
      if (g.polar !== undefined) spherical.phi = THREE.MathUtils.lerp(spherical.phi, g.polar, ease);
      camera.position.copy(orbit.target).add(_offset.setFromSpherical(spherical));
      camera.lookAt(orbit.target);
      const arrived =
        orbit.target.distanceTo(g.target) < 0.002 &&
        Math.abs(spherical.radius - g.distance) < 0.002 &&
        (g.azimuth === undefined || Math.abs(turn(spherical.theta, g.azimuth)) < 0.002) &&
        (g.polar === undefined || Math.abs(spherical.phi - g.polar) < 0.002);
      if (arrived) goal.current = null;
      moving = true;
    }

    if (Math.abs(shiftGoal - shift.current) > 0.5 || (shift.current !== 0 && !perspective.view)) {
      shift.current = reducedMotion() ? shiftGoal : shift.current + (shiftGoal - shift.current) * Math.min(1, delta * 9);
      if (Math.abs(shiftGoal - shift.current) <= 0.5) shift.current = shiftGoal;
      if (Math.abs(shift.current) < 0.5) perspective.clearViewOffset();
      else perspective.setViewOffset(size.width, size.height, Math.round(shift.current), 0, size.width, size.height);
      moving = true;
    } else if (perspective.view && (perspective.view.fullWidth !== size.width || perspective.view.fullHeight !== size.height)) {
      perspective.setViewOffset(size.width, size.height, Math.round(shift.current), 0, size.width, size.height);
      moving = true;
    }

    if (moving) {
      orbit.update();
      invalidate();
    }
  });

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      enablePan={false}
      enableZoom
      enableRotate
      // Zoom limits follow the resting framing; zooming out can still show the whole model.
      minDistance={home.distance * 0.3}
      maxDistance={Math.max(home.distance * 1.3, rest * 1.05)}
      minPolarAngle={Math.PI / 3.4}
      maxPolarAngle={(Math.PI * 2.4) / 3.4}
      target={[0, 0, 0]}
      onStart={() => {
        // Any touch ends the opening swing and any glide in progress.
        swing.current.until = 0;
        goal.current = null;
        // The customer has taken over: a close-up ending later doesn't pull the camera back.
        hadCloseUp.current = false;
        looking.current = 'home';
        onUserControl?.();
      }}
    />
  );
}

type Props = SceneProps & {
  onReady?: (state: RootState) => void;
  /** Seconds of opening swing; 0 means the camera never swings (the landing). */
  swingSeconds?: number;
  /** Where the piece sits in its frame band: centred (the creator and the landing). */
  homeAnchor?: 'center' | 'bottom';
  /** With `homeAnchor` 'bottom', the gap left under the piece, in canvas px. */
  homeGapPx?: number;
  /** The viewport width at or below which the fallback framing treats the
   * canvas as a phone (v1 passes 860, matching the rest of its layout). */
  overlayBreakpoint?: number;
  /** What the piece shows (the landing's showcase build): a change asks for a frame. */
  designKey?: string;
  /** Work out tooth shapes ahead in idle time (the creator). */
  presculpt?: boolean;
  /** Compile the shaders a design will reach for ahead in idle time (not the landing). */
  warm?: boolean;
};

const Scene = memo(function Scene({
  customizations,
  selectedTeeth,
  isSelectionMode,
  selectionLook,
  toggleToothSelection,
  inscriptions,
  photoImage,
  poster,
  closeUp,
  view,
  onUserControl,
  onReady,
  frame,
  onMissTap,
  jawOpen,
  swingSeconds,
  homeAnchor,
  homeGapPx,
  overlayBreakpoint,
  designKey,
  presculpt,
  warm,
}: Props) {
  const [focus, setFocus] = useState<THREE.Vector3 | null>(null);
  const [drawn, setDrawn] = useState(false);
  // Fixed for the life of the view. (A monitor that stepped it up and down reallocated the canvas
  // mid-drag, and with the canvas drawing on demand its frame counts were meaningless.)
  const [cap] = useState(pixelCap);
  // A phone short of memory can drop the canvas's context. What comes back has lost the baked rooms the
  // metal and stones are lit by (they'd be black), so start over with a new canvas, without the opening swing.
  const [restored, setRestored] = useState(0);
  // /configurator?fps shows a frame-rate meter, for checking real phones.
  const showFps = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('fps');

  // While picking teeth a tap selects, so any close-up ends.
  useEffect(() => {
    if (isSelectionMode) setFocus(null);
  }, [isSelectionMode]);

  return (
    <div className="viewer-canvas">
      <Canvas
        key={restored}
        frameloop="demand"
        dpr={[1, cap]}
        gl={{ antialias: true, alpha: true }}
        onCreated={(state) => {
          const startOver = () => {
            // The new camera opens on the whole piece, so no tooth is being looked at.
            setFocus(null);
            setRestored((n) => n + 1);
          };
          state.gl.domElement.addEventListener('webglcontextrestored', startOver, { once: true });
          onReady?.(state);
        }}
        onPointerMissed={(event) => {
          setFocus(null);
          // A tap (not the end of a drag) on no tooth.
          if (event.type === 'click') onMissTap?.();
        }}
        role="img"
        aria-label="Interactive 3D model of your grillz. Drag to rotate, tap a tooth to look closer."
      >
        {showFps && <Stats />}
        <PerspectiveCamera makeDefault position={[0, 0, 10]} fov={CAMERA_FOV} />
        <Rig focus={focus} started={drawn} closeUp={closeUp} view={view} onUserControl={onUserControl} frame={frame} swingSeconds={restored ? 0 : swingSeconds} homeAnchor={homeAnchor} homeGapPx={homeGapPx} overlayBreakpoint={overlayBreakpoint} designKey={designKey} />
        {selectionLook === 'glow' && isSelectionMode && selectedTeeth.length > 0 && <GlowPass />}
        {/* No lamps: the piece is lit by the rooms its materials reflect (redesign/look.ts), with its own soft shadow. */}
        <GrillzModel
          customizations={customizations}
          selectedTeeth={selectedTeeth}
          isSelectionMode={isSelectionMode}
          selectionLook={selectionLook}
          toggleToothSelection={toggleToothSelection}
          inscriptions={inscriptions}
          photoImage={photoImage}
          onFocusTooth={(point) => setFocus((current) => (current && current.distanceTo(point) < 0.3 ? null : point))}
          onDrawn={() => setDrawn(true)}
          jawOpen={jawOpen}
          presculpt={presculpt}
          warm={warm}
        />
      </Canvas>
      {/* The still the builder opens on; the live model, drawn in the same place, fades in over it. */}
      {poster && <ViewerPoster src={poster} frame={frame} done={drawn} />}
    </div>
  );
});

export default Scene;
