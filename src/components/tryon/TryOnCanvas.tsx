import { useEffect, useMemo, useRef, type MutableRefObject, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { buildPiece, setJaw } from '../three/redesign/piece';
import { dressTooth, toothLook } from '../three/redesign/dress';
import { lookFor } from '../three/redesign/look';
import { toothCustomization } from '../../lib/toothCustomization';
import { baseToothState } from '../../lib/hooks/useGrillzCustomization';
import { TRYON_DESIGN, TRYON_TEETH } from '../../lib/tryon/design';
import {
  blendshapeJawOpen,
  blendshapeSmile,
  coverMap,
  eulerFromMatrix,
  fitScale,
  initialSmileGate,
  landmarkTurnSign,
  lerpTowards,
  mouthGeometry,
  normaliseOpenScaled,
  smileRatio,
  TRYON_TUNING,
  updateSmileGate,
  type GrillzGateState,
  type SmileGate,
} from '../../lib/tryon/fit';
import type { LatestResult } from './useFaceTracker';
import { TryOnDebugOverlay } from './TryOnDebugOverlay';

/**
 * The live grillz view (SPIKE_PLAN §4.2, §5.3–§5.4; FIX_PLAN §1–§3). Its OWN
 * <Canvas> with a continuous render loop, layered transparently over the
 * <video> — the shared Scene stays on demand (frameloop="demand") and is
 * not touched.
 *
 * Render: the real `buildPiece` piece, dressed only on the design's teeth
 * via `dressTooth` + `toothLook` (the same path as GrillzModel). The clear
 * resin holder and the shadow are hidden in try-on code only
 * (visible = false on the named objects after build) — no flag was added to
 * `buildPiece`, so the shared builder is unchanged. Bare (non-covered)
 * teeth show nothing: only dressed caps render.
 *
 * Fit (FIX_PLAN §1): the piece is anchored at the BITE LINE (upper lip +
 * BITE_FRACTION × gap), not the lip-opening centre, and scaled so its
 * front-6 width equals widthFraction of the lip-corner span. The jaw is
 * driven by the jawOpen blendshape, capped at 0.5 — never by the lip gap,
 * which is a smile, not a jaw drop.
 *
 * Visibility (FIX_PLAN §2): Haleem's rule — the grillz stay hidden until
 * he smiles. A hysteresis gate on r = gap / width (show ≥ 0.12, hide ≤
 * 0.08, debounced 3 frames in / 5 frames out) fades the canvas element's
 * CSS opacity in/out; the group is only set invisible once the fade-out
 * completes.
 *
 * Metal (FIX_PLAN §3): the dressed caps' materials are CLONED here and
 * tamed (envMapIntensity 0.6, roughness 0.25) — try-on-only, the shared
 * matFor cache and the builder are untouched. Exposure 0.85.
 *
 * Camera: orthographic, 1 scene unit = 1 CSS pixel, origin at the stage
 * centre. The fit is then a pure 2D scale problem.
 */

export type TryOnUiState = {
  facePresent: boolean;
  visible: boolean;
  open01: number;
  jawOpenBlendshape: number | null;
  yawDeg: number;
  pieceFront6Width: number | null;
  mouthWidthPx: number;
  turnSign: -1 | 0 | 1;
  /** Smoothed smile ratio r = gapPx / widthPx — the gate signal. */
  r: number;
  /** Raw 13–14 gap this frame, video px. */
  gapPx: number;
  mouthSmileLeft: number | null;
  mouthSmileRight: number | null;
  gateState: GrillzGateState;
};

/**
 * Vertical nudge of the piece off the bite line, screen px. Starting value
 * 0 — tuned in the calibration session, step ±4 px (FIX_PLAN §1.3 step 3).
 */
const FIT_Y_OFFSET_PX = 0;

/** Try-on-only metal (FIX_PLAN §3.3 step 2): the plan's specified values. */
const TRYON_METAL = { envMapIntensity: 0.6, roughness: 0.25 } as const;
/** Try-on-only exposure (FIX_PLAN §3.3 step 3). */
const TRYON_EXPOSURE = 0.85;

function CameraLookAt() {
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    camera.lookAt(0, 0, 0);
  }, [camera]);
  return null;
}

function TryOnPiece({
  videoRef,
  resultRef,
  uiRef,
  onPieceMeasured,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  resultRef: RefObject<LatestResult | null>;
  uiRef: MutableRefObject<TryOnUiState>;
  onPieceMeasured: (front6Width: number) => void;
}) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const size = useThree((state) => state.size);
  const groupRef = useRef<THREE.Group>(null);

  const look = useMemo(() => lookFor(gl), [gl]);

  // Build + dress + measure in ONE memo, during render — before the piece
  // is parented under the scaled/rotated wrapper group and before any
  // tracking frame runs. Measuring later (in an effect) is nondeterministic:
  // the wrapper's rotation at that moment changes the bounding box by up
  // to ~12% between runs, and the fit scale derives from it. Measured here,
  // the width is in the piece's own frame (root scale included, wrapper
  // scale excluded) — exactly the frame the fit scale multiplies.
  const { piece, front6Width } = useMemo(() => {
    const built = buildPiece(look);
    const customizations = Array.from({ length: 32 }, (_, index) =>
      TRYON_TEETH.includes(index as (typeof TRYON_TEETH)[number])
        ? toothCustomization(TRYON_DESIGN.teeth.find((tooth) => tooth.index === index)!, TRYON_DESIGN, index)
        : { ...baseToothState },
    );
    built.teeth.forEach((slot, index) => dressTooth(slot, look, toothLook(customizations[index])));
    built.root.traverse((object) => {
      if (object.name === 'holder_block' || object.name === 'holder_gum' || object.name === 'piece_shadow') {
        object.visible = false;
      }
    });
    // Only dressed caps render (SPIKE_PLAN §4.3.4). The clear resin tooth
    // under each cap is part of the builder's stand look: on a face it
    // reads as extra white teeth — the bare teeth flanking the gold set in
    // the first desktop run — so the resin and its back walls are hidden in
    // try-on code only. The user's real teeth are behind the caps.
    built.teeth.forEach((slot) => {
      slot.resin.visible = false;
      slot.back.visible = false;
    });
    // Try-on-only metal (FIX_PLAN §3.3 step 2): the caps face the camera
    // dead-on through an orthographic camera, so every front face samples
    // nearly the same bright region of the jeweler's light tent and the
    // gold reads pale, near-white. Clone the dressed caps' materials here
    // and tame the clones — envMapIntensity 1 → 0.6, roughness 0.17 →
    // 0.25 — so the tent stops washing the caps to white and each face
    // samples a wider, more varied part of it. The try-on canvas has its
    // own renderer, so lookFor(gl) is already a separate Look instance,
    // and cloning here cannot affect the builder: the shared matFor cache
    // is untouched. Do NOT edit METAL_RGB or matFor in shared look.ts —
    // the §3.3 control experiment (builder gold on the same phone) decides
    // whether the builder is pale too, and it has not been run yet.
    // Stones (diamondMat via the cap's deco children) are not cloned: the
    // paleness complaint is about the caps.
    const clonedMats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    built.teeth.forEach((slot) => {
      if (!slot.cap.visible) return;
      const material = slot.cap.material as THREE.MeshStandardMaterial;
      let clone = clonedMats.get(material);
      if (!clone) {
        clone = material.clone();
        clone.envMapIntensity = TRYON_METAL.envMapIntensity;
        clone.roughness = TRYON_METAL.roughness;
        clonedMats.set(material, clone);
      }
      slot.cap.material = clone;
    });
    // Measure the front-6 width once, from the built piece — no magic numbers.
    built.root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    [5, 6, 7, 8, 9, 10].forEach((index) => {
      const slot = built.teeth[index];
      if (slot?.cap.visible) box.expandByObject(slot.cap);
    });
    return { piece: built, front6Width: box.max.x - box.min.x };
  }, [look]);

  // The studio lights whatever has no room of its own (as in GrillzModel).
  useEffect(() => {
    const previous = scene.environment;
    scene.environment = look.studioEnv;
    return () => {
      scene.environment = previous;
    };
  }, [scene, look]);

  const front6WidthRef = useRef<number | null>(null);
  useEffect(() => {
    front6WidthRef.current = front6Width;
    onPieceMeasured(front6Width);
  }, [front6Width, onPieceMeasured]);

  // Smoothed fit state (SPIKE_PLAN §5.4: raw landmarks jitter visibly).
  const smooth = useRef({
    centreX: 0,
    biteY: 0,
    widthPx: 0,
    rollRad: 0,
    open01: 0,
    r: 0,
    jaw01: 0,
    yaw: 0,
    pitch: 0,
    started: false,
  });

  // Last good jawOpen blendshape — held when a frame has none, never
  // falling back to the lip gap (FIX_PLAN §1.3 step 1).
  const lastJawOpenRef = useRef(0);
  // The smile gate (FIX_PLAN §2.3): debounced, hysteresis, fading.
  const gateRef = useRef<SmileGate>(initialSmileGate);

  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;
    const latest = resultRef.current;
    const video = videoRef.current;
    const landmarks = latest?.result.faceLandmarks?.[0];
    if (!latest || !landmarks || !video) {
      group.visible = false;
      gl.domElement.style.opacity = '0';
      gateRef.current = initialSmileGate;
      uiRef.current = { ...uiRef.current, facePresent: false, visible: false, gateState: 'hidden', r: 0 };
      return;
    }
    const geometry = mouthGeometry(landmarks, latest.videoWidth, latest.videoHeight);
    const matrix = latest.result.facialTransformationMatrixes?.[0];
    const euler = matrix ? eulerFromMatrix(matrix.data) : { yaw: 0, pitch: 0, roll: 0 };
    const jawOpen = blendshapeJawOpen(latest.result.faceBlendshapes?.[0]?.categories);
    const smile = blendshapeSmile(latest.result.faceBlendshapes?.[0]?.categories);
    // open01 is the readout / legacy open signal only — the jaw and the
    // gate do NOT use it (FIX_PLAN §1.3 step 1, §2.3).
    const open01 = normaliseOpenScaled(geometry.gapPx, geometry.widthPx);
    const r = smileRatio(geometry.gapPx, geometry.widthPx);
    if (jawOpen !== null) lastJawOpenRef.current = jawOpen;
    const jawTarget = Math.min(1, Math.max(0, lastJawOpenRef.current));
    const state = smooth.current;
    if (!state.started) {
      state.centreX = geometry.centreX;
      state.biteY = geometry.biteY;
      state.widthPx = geometry.widthPx;
      state.rollRad = geometry.rollRad;
      state.open01 = open01;
      state.r = r;
      state.jaw01 = jawTarget;
      state.yaw = euler.yaw;
      state.pitch = euler.pitch;
      state.started = true;
    } else {
      state.centreX = lerpTowards(state.centreX, geometry.centreX, TRYON_TUNING.alphaPosition);
      state.biteY = lerpTowards(state.biteY, geometry.biteY, TRYON_TUNING.alphaPosition);
      state.widthPx = lerpTowards(state.widthPx, geometry.widthPx, TRYON_TUNING.alphaScale);
      state.rollRad = lerpTowards(state.rollRad, geometry.rollRad, TRYON_TUNING.alphaPosition);
      state.open01 = lerpTowards(state.open01, open01, TRYON_TUNING.alphaOpen);
      state.r = lerpTowards(state.r, r, TRYON_TUNING.alphaOpen);
      state.jaw01 = lerpTowards(state.jaw01, jawTarget, TRYON_TUNING.alphaOpen);
      state.yaw = lerpTowards(state.yaw, euler.yaw, TRYON_TUNING.alphaPosition);
      state.pitch = lerpTowards(state.pitch, euler.pitch, TRYON_TUNING.alphaPosition);
    }
    // Video px → stage px (the video is object-fit: cover over the stage).
    // The piece origin is the bite line (FIX_PLAN §1.3 step 3).
    const mapped = coverMap(state.centreX, state.biteY, latest.videoWidth, latest.videoHeight, size.width, size.height);
    const mouthWidthStagePx = state.widthPx * mapped.scale;
    const pieceWidth = front6WidthRef.current;
    const scale = pieceWidth ? fitScale(mouthWidthStagePx * TRYON_TUNING.widthFraction, pieceWidth) : 1;
    group.position.set(mapped.x - size.width / 2, size.height / 2 - (mapped.y + FIT_Y_OFFSET_PX), 0);
    group.scale.setScalar(scale);
    // Roll comes from the lip line (screen space, y down → negate for
    // three.js y-up); yaw/pitch come from the transformation matrix.
    group.rotation.order = 'ZYX';
    group.rotation.set(
      Math.max(-0.5, Math.min(0.5, state.pitch)),
      Math.max(-0.6, Math.min(0.6, state.yaw)),
      -state.rollRad,
    );
    // Jaw from the jawOpen blendshape only, capped — a smile's jaw drop is
    // small (FIX_PLAN §1.3 step 1). setJaw max ≈ 0.06 rad at the cap.
    setJaw(piece, Math.min(state.jaw01, TRYON_TUNING.jawCap));
    // Smile gate (FIX_PLAN §2.3): debounced hysteresis on the smoothed r,
    // yaw gate alongside. Fade the CANVAS element's CSS opacity — never the
    // shared materials — and only set group.visible = false once the
    // fade-out completes, so a hidden canvas costs no GPU.
    const nowMs = performance.now();
    const yawOk = Math.abs(state.yaw) <= TRYON_TUNING.maxYawRad;
    gateRef.current = updateSmileGate(gateRef.current, { r: state.r, facePresent: true, yawOk, nowMs });
    const gate = gateRef.current;
    let opacity = 0;
    if (gate.state === 'visible') opacity = 1;
    else if (gate.state === 'fading-in') opacity = Math.min(1, (nowMs - gate.transitionAtMs) / TRYON_TUNING.fadeInMs);
    else if (gate.state === 'fading-out') opacity = Math.max(0, 1 - (nowMs - gate.transitionAtMs) / TRYON_TUNING.fadeOutMs);
    gl.domElement.style.opacity = String(opacity);
    group.visible = gate.state !== 'hidden';
    uiRef.current = {
      facePresent: true,
      // The hint follows the DEBOUNCED visibility, not the raw per-frame r.
      visible: gate.state === 'visible' || gate.state === 'fading-in',
      open01: state.open01,
      jawOpenBlendshape: jawOpen,
      yawDeg: (state.yaw * 180) / Math.PI,
      pieceFront6Width: pieceWidth,
      mouthWidthPx: state.widthPx,
      turnSign: landmarkTurnSign(landmarks),
      r: state.r,
      gapPx: geometry.gapPx,
      mouthSmileLeft: smile.left,
      mouthSmileRight: smile.right,
      gateState: gate.state,
    };
  });

  return (
    <group ref={groupRef}>
      <primitive object={piece.root} />
    </group>
  );
}

export function TryOnCanvas({
  videoRef,
  resultRef,
  uiRef,
  onPieceMeasured,
  debug,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  resultRef: RefObject<LatestResult | null>;
  uiRef: MutableRefObject<TryOnUiState>;
  onPieceMeasured: (front6Width: number) => void;
  /** Landmark overlay on (FIX_PLAN §0): `?debug` or the open Test readout. */
  debug: boolean;
}) {
  return (
    <>
      <Canvas
        orthographic
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: false }}
        // The camera sits far back on purpose: the wrapper scales the piece
        // ~30x to match the mouth, so the arch's depth (a few scene units)
        // becomes tens of world units. A camera at z=10 with near=0.1 clips
        // the front teeth — they sit in front of the near plane while the
        // corner teeth stay visible (seen in the first desktop fake-camera
        // run: four white corner blocks, no front teeth). At z=100 the whole
        // scaled piece is inside [near, far]. Orthographic, so distance does
        // not change the size.
        camera={{ position: [0, 0, 100], near: 0.1, far: 400 }}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        onCreated={({ gl }) => {
          // Exposure (FIX_PLAN §3.3 step 3): ACES rolls off exactly the
          // bright highlights the metal lives in. Affects the WebGL canvas
          // only, not the <video> element behind it.
          gl.toneMappingExposure = TRYON_EXPOSURE;
        }}
      >
        <CameraLookAt />
        <TryOnPiece videoRef={videoRef} resultRef={resultRef} uiRef={uiRef} onPieceMeasured={onPieceMeasured} />
      </Canvas>
      <TryOnDebugOverlay videoRef={videoRef} resultRef={resultRef} active={debug} />
    </>
  );
}
