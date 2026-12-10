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
  coverMap,
  eulerFromMatrix,
  fitScale,
  landmarkTurnSign,
  lerpTowards,
  mouthGeometry,
  normaliseOpenScaled,
  shouldShowGrillz,
  TRYON_TUNING,
} from '../../lib/tryon/fit';
import type { LatestResult } from './useFaceTracker';

/**
 * The live grillz view (SPIKE_PLAN §4.2, §5.3–§5.4). Its OWN <Canvas> with
 * a continuous render loop, layered transparently over the <video> — the
 * shared Scene stays on demand (frameloop="demand") and is not touched.
 *
 * Render: the real `buildPiece` piece, dressed only on the design's teeth
 * via `dressTooth` + `toothLook` (the same path as GrillzModel). The clear
 * resin holder and the shadow are hidden in try-on code only
 * (visible = false on the named objects after build) — no flag was added to
 * `buildPiece`, so the shared builder is unchanged. Bare (non-covered)
 * teeth show nothing: only dressed caps render.
 *
 * Camera: orthographic, 1 scene unit = 1 CSS pixel, origin at the stage
 * centre. The fit is then a pure 2D scale problem: the piece is scaled so
 * its measured front-6 width equals the mouth width on screen.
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
};

/** Vertical nudge of the piece off the mouth centre, screen px. 0 until the
 * phone clips say otherwise (SPIKE_PLAN §5.3: position at the mouth centre). */
const FIT_Y_OFFSET_PX = 0;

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
    centreY: 0,
    widthPx: 0,
    rollRad: 0,
    open01: 0,
    yaw: 0,
    pitch: 0,
    started: false,
  });

  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;
    const latest = resultRef.current;
    const video = videoRef.current;
    const landmarks = latest?.result.faceLandmarks?.[0];
    if (!latest || !landmarks || !video) {
      group.visible = false;
      uiRef.current = { ...uiRef.current, facePresent: false, visible: false };
      return;
    }
    const geometry = mouthGeometry(landmarks, latest.videoWidth, latest.videoHeight);
    const matrix = latest.result.facialTransformationMatrixes?.[0];
    const euler = matrix ? eulerFromMatrix(matrix.data) : { yaw: 0, pitch: 0, roll: 0 };
    const jawOpen = blendshapeJawOpen(latest.result.faceBlendshapes?.[0]?.categories);
    const open01 = normaliseOpenScaled(geometry.gapPx, geometry.widthPx);
    const state = smooth.current;
    if (!state.started) {
      state.centreX = geometry.centreX;
      state.centreY = geometry.centreY;
      state.widthPx = geometry.widthPx;
      state.rollRad = geometry.rollRad;
      state.open01 = open01;
      state.yaw = euler.yaw;
      state.pitch = euler.pitch;
      state.started = true;
    } else {
      state.centreX = lerpTowards(state.centreX, geometry.centreX, TRYON_TUNING.alphaPosition);
      state.centreY = lerpTowards(state.centreY, geometry.centreY, TRYON_TUNING.alphaPosition);
      state.widthPx = lerpTowards(state.widthPx, geometry.widthPx, TRYON_TUNING.alphaScale);
      state.rollRad = lerpTowards(state.rollRad, geometry.rollRad, TRYON_TUNING.alphaPosition);
      state.open01 = lerpTowards(state.open01, open01, TRYON_TUNING.alphaOpen);
      state.yaw = lerpTowards(state.yaw, euler.yaw, TRYON_TUNING.alphaPosition);
      state.pitch = lerpTowards(state.pitch, euler.pitch, TRYON_TUNING.alphaPosition);
    }
    // Video px → stage px (the video is object-fit: cover over the stage).
    const mapped = coverMap(state.centreX, state.centreY, latest.videoWidth, latest.videoHeight, size.width, size.height);
    const mouthWidthStagePx = state.widthPx * mapped.scale;
    const pieceWidth = front6WidthRef.current;
    const scale = pieceWidth ? fitScale(mouthWidthStagePx, pieceWidth) : 1;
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
    setJaw(piece, state.open01);
    const visible = shouldShowGrillz(true, state.open01, state.yaw);
    group.visible = visible;
    uiRef.current = {
      facePresent: true,
      visible,
      open01: state.open01,
      jawOpenBlendshape: jawOpen,
      yawDeg: (state.yaw * 180) / Math.PI,
      pieceFront6Width: pieceWidth,
      mouthWidthPx: state.widthPx,
      turnSign: landmarkTurnSign(landmarks),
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
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  resultRef: RefObject<LatestResult | null>;
  uiRef: MutableRefObject<TryOnUiState>;
  onPieceMeasured: (front6Width: number) => void;
}) {
  return (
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
    >
      <CameraLookAt />
      <TryOnPiece videoRef={videoRef} resultRef={resultRef} uiRef={uiRef} onPieceMeasured={onPieceMeasured} />
    </Canvas>
  );
}
