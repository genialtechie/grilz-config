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
  innerLipPolygon,
  innerLipWidth,
  jawDropMm,
  jawRotationForDrop,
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
import {
  initialTeethPresence,
  updateTeethPresence,
  type TeethPresence,
  type TeethPresenceState,
} from '../../lib/tryon/teethFit';
import { loadTeethSegmenter, releaseTeethSegmenter, type TeethMaskResult, type TeethSegmenter } from '../../lib/tryon/teethSegmenter';
import { crashTelemetry } from '../../lib/tryon/crashTelemetry';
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
 * Fit (FABLE build, RESEARCH_FABLE §5c): the piece is anchored at the BITE
 * LINE (upper lip + BITE_FRACTION × gap) and scaled so its front-6 width
 * equals innerWidthFraction of the INNER-lip width — the teeth span, not
 * the lip-corner span. The jaw is driven by the measured mouth state
 * (gap in millimetres × jawGapFraction × (1 − mouthSmile) → hinge
 * rotation), so a wide-open mouth drops the lower row ~8–10 mm instead
 * of the old capped ~3.3 mm. The jawOpen blendshape is NOT the driver:
 * it reads ~0 in the page's VIDEO mode while the mouth is wide open.
 * The stencil is the inner-lip POLYGON itself (exact lip
 * occlusion, no model needed): caps render only inside the actual mouth
 * opening, and a closed mouth collapses the polygon to a line, so the
 * grillz clip away even if the gate lags.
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
  /** Teeth segmenter: off (not started) / loading / ready on a backend / unavailable. */
  segStatus: 'off' | 'loading' | 'webgpu' | 'wasm' | 'unavailable';
  /** Last segmenter run, ms (null = no run yet). */
  segMs: number | null;
  /** Segmenter runs completed this session (CRASH_FIX telemetry). */
  segRuns: number;
  /** Teeth pixels in model coords from the last run (null = no run yet). */
  segTeethPx: number | null;
  /** Teeth-presence signal (unknown = segmenter not reporting yet). */
  teethPresence: TeethPresenceState;
  /** Whether the mouth-opening stencil is currently clipping the caps. */
  stencilOn: boolean;
  /** Lower-jaw drop in millimetres this frame (FABLE build: gap × (1 − mouthSmile)). */
  jawDropMm: number;
  /** Inner-lip width in video px this frame (FABLE build: the teeth span). */
  innerWidthPx: number;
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
  maskRef,
  onPieceMeasured,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  resultRef: RefObject<LatestResult | null>;
  uiRef: MutableRefObject<TryOnUiState>;
  /** Latest teeth mask (written by the segmenter run loop, read by the debug overlay). */
  maskRef: MutableRefObject<TeethMaskResult | null>;
  onPieceMeasured: (front6Width: number) => void;
}) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const size = useThree((state) => state.size);
  const groupRef = useRef<THREE.Group>(null);

  const look = useMemo(() => lookFor(gl), [gl]);

  /**
   * Inner-lip polygon stencil uniforms (FABLE build). ONE shared record:
   * every stencilled material reads the same uniform objects, updated once
   * per frame in useFrame. The stencil clips cap fragments outside the
   * inner-lip polygon — the actual mouth opening, in video px. The polygon
   * is the teeth boundary, so this is exact lip occlusion with no model
   * involved: no gold on lips, and a closed mouth collapses the polygon
   * to a line, so the grillz clip away even if the gate lags. The array
   * holds 21 points: the 20 contour points plus the first point repeated,
   * so the shader loop can read poly[i+1] without a modulo.
   * The uniforms are screen-space: gl_FragCoord -> stage px -> video px
   * through the same cover transform the fit uses.
   */
  const stencilUniforms = useMemo(
    () => ({
      uStencilEnabled: { value: 0 },
      uStencilPoly: { value: Array.from({ length: 21 }, () => new THREE.Vector2(0, 0)) },
      uVideoSize: { value: new THREE.Vector2(1, 1) },
      uStageSize: { value: new THREE.Vector2(1, 1) },
      uCoverScale: { value: 1 },
      uCoverOffset: { value: new THREE.Vector2(0, 0) },
      uDpr: { value: 1 },
    }),
    [],
  );

  /**
   * Inject the stencil discard into a cloned material. The discard runs
   * before lighting, so a clipped fragment costs nothing downstream.
   * customProgramCacheKey is constant: the stencil code is identical for
   * every stencilled material, and three still keys the program on the
   * material's own parameters, so different materials do not collide.
   */
  const stencilize = useMemo(
    () => (material: THREE.Material) => {
      const std = material as THREE.MeshStandardMaterial;
      std.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, stencilUniforms);
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform float uStencilEnabled;
uniform vec2 uStencilPoly[21];
uniform vec2 uVideoSize;
uniform vec2 uStageSize;
uniform float uCoverScale;
uniform vec2 uCoverOffset;
uniform float uDpr;`,
          )
          .replace(
            '#include <clipping_planes_fragment>',
            `#include <clipping_planes_fragment>
if (uStencilEnabled > 0.5) {
  vec2 stagePx = vec2(gl_FragCoord.x / uDpr, uStageSize.y - gl_FragCoord.y / uDpr);
  vec2 videoPx = (stagePx - uCoverOffset) / uCoverScale;
  // Point-in-polygon (ray casting, even-odd) against the inner-lip
  // polygon. poly[20] repeats poly[0], so the loop never wraps.
  bool inside = false;
  for (int i = 0; i < 20; i++) {
    vec2 a = uStencilPoly[i];
    vec2 b = uStencilPoly[i + 1];
    if ((a.y > videoPx.y) != (b.y > videoPx.y)) {
      float xinters = (b.x - a.x) * (videoPx.y - a.y) / (b.y - a.y) + a.x;
      if (videoPx.x < xinters) inside = !inside;
    }
  }
  if (!inside) discard;
}`,
          );
      };
      std.customProgramCacheKey = () => 'tryon-teeth-stencil';
    },
    [stencilUniforms],
  );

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
        stencilize(clone);
        clonedMats.set(material, clone);
      }
      slot.cap.material = clone;
    });
    // Teeth stencil (no-training build): the same treatment for any deco
    // children (stones, charms) under a dressed cap, so a clipped cap
    // never leaves a floating stone behind. Deduped per shared material,
    // like the metal clones — the shared builder materials are untouched.
    // (For this one design the deco group is empty, so this is a no-op
    // today; it exists so a future design with stones is stencilled too.)
    const stencilMats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
    built.teeth.forEach((slot) => {
      if (!slot.cap.visible) return;
      slot.cap.traverse((object) => {
        if (!(object instanceof THREE.Mesh) || object === slot.cap) return;
        const material = object.material as THREE.MeshStandardMaterial;
        let clone = stencilMats.get(material);
        if (!clone) {
          clone = material.clone();
          stencilize(clone);
          stencilMats.set(material, clone);
        }
        object.material = clone;
      });
    });
    // Measure the front-6 width once, from the built piece — no
    // magic numbers. The fit scale derives from it.
    built.root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    [5, 6, 7, 8, 9, 10].forEach((index) => {
      const slot = built.teeth[index];
      if (slot?.cap.visible) box.expandByObject(slot.cap);
    });
    return { piece: built, front6Width: box.max.x - box.min.x };
  }, [look, stencilize]);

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
  // The polygon is smoothed per point, with the same alpha as position,
  // so the stencil never jitters against the piece.
  const smooth = useRef({
    centreX: 0,
    centreY: 0,
    biteY: 0,
    widthPx: 0,
    gapPx: 0,
    rollRad: 0,
    open01: 0,
    r: 0,
    smile01: 0,
    yaw: 0,
    pitch: 0,
    poly: [] as { x: number; y: number }[],
    started: false,
  });

  // Last good mouthSmile blendshape (average of L/R) — held when a frame
  // has none, never falling back to the lip gap (FIX_PLAN §1.3 step 1).
  // jawOpen is read for the diagnostic readout only; it does NOT drive
  // the jaw (it reads ~0 in VIDEO mode while the mouth is wide open —
  // see jawDropMm in fit.ts).
  const lastSmileRef = useRef(0);
  // The smile gate (FIX_PLAN §2.3): debounced, hysteresis, fading.
  const gateRef = useRef<SmileGate>(initialSmileGate);

  // Teeth segmenter (no-training build). Loaded lazily once the piece is
  // live — the 15 MB model and the ORT runtime are never downloaded for
  // a page whose camera never starts. The run loop is a plain interval,
  // not part of the render loop: inference must never block a frame.
  // If the session cannot be created, the segmenter stays unavailable and
  // the try-on behaves exactly as before (fail-open).
  const segmenterRef = useRef<TeethSegmenter | null>(null);
  const segmenterStatusRef = useRef<'off' | 'loading' | 'webgpu' | 'wasm' | 'unavailable'>('off');
  const presenceRef = useRef<TeethPresence>(initialTeethPresence);
  const maskRunRef = useRef({ inFlight: false, lastRunMs: 0 });
  const segStatsRef = useRef({ ms: null as number | null, teethPx: null as number | null });

  useEffect(() => {
    let cancelled = false;
    segmenterStatusRef.current = 'loading';
    crashTelemetry.noteSegLoading();
    void loadTeethSegmenter().then(
      (segmenter) => {
        if (cancelled) {
          segmenter.dispose();
          return;
        }
        segmenterRef.current = segmenter;
        segmenterStatusRef.current = segmenter.backend;
      },
      () => {
        if (!cancelled) {
          segmenterStatusRef.current = 'unavailable';
          crashTelemetry.noteSegUnavailable();
        }
      },
    );
    // CRASH_FIX: the run loop is diagnostics-only now (the stencil no
    // longer depends on the mask), so it runs at most every 500 ms
    // instead of 100 ms — one fifth the inference load and one fifth
    // the allocation rate. A run that throws 3 times in a row disables
    // the segmenter (fail-open) instead of thrashing a broken session.
    const timer = window.setInterval(() => {
      const segmenter = segmenterRef.current;
      const video = videoRef.current;
      const now = performance.now();
      if (!segmenter || !video || !video.videoWidth) return;
      // No face, no inference — the full-frame model would only read the
      // room (and PROOF4 shows it correctly reads nothing there, but the
      // run still costs 25–90 ms).
      if (!resultRef.current?.result.faceLandmarks?.[0]) return;
      if (maskRunRef.current.inFlight) return;
      if (now - maskRunRef.current.lastRunMs < 500) return;
      if (segmenter.failures >= 3) {
        window.clearInterval(timer);
        segmenterStatusRef.current = 'unavailable';
        crashTelemetry.noteSegUnavailable();
        return;
      }
      maskRunRef.current.inFlight = true;
      maskRunRef.current.lastRunMs = now;
      void segmenter.run(video).then(
        (result) => {
          maskRunRef.current.inFlight = false;
          if (cancelled) return;
          maskRef.current = result;
          presenceRef.current = updateTeethPresence(presenceRef.current, result.teethPx);
          segStatsRef.current = { ms: result.ms, teethPx: result.teethPx };
          crashTelemetry.noteSegRun(segmenter.backend, result.ms);
        },
        () => {
          maskRunRef.current.inFlight = false;
        },
      );
    }, 500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      segmenterRef.current?.dispose();
      segmenterRef.current = null;
      // CRASH_FIX: reset the loader memo so a later remount (stop /
      // start camera) creates a FRESH session — the old memo kept the
      // disposed one and the segmenter silently never ran again.
      releaseTeethSegmenter();
    };
  }, [videoRef, resultRef, maskRef]);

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
    // The inner-lip polygon, video px — the teeth boundary (FABLE build).
    const rawPoly = innerLipPolygon(landmarks, latest.videoWidth, latest.videoHeight);
    // open01 is the readout / legacy open signal only — the jaw and the
    // gate do NOT use it (FIX_PLAN §1.3 step 1, §2.3).
    const open01 = normaliseOpenScaled(geometry.gapPx, geometry.widthPx);
    const r = smileRatio(geometry.gapPx, geometry.widthPx);
    const smileAvg =
      smile.left !== null && smile.right !== null ? (smile.left + smile.right) / 2 : smile.left ?? smile.right;
    if (smileAvg !== null && smileAvg !== undefined) lastSmileRef.current = smileAvg;
    const smileTarget = Math.min(1, Math.max(0, lastSmileRef.current));
    const state = smooth.current;
    if (!state.started) {
      state.centreX = geometry.centreX;
      state.centreY = geometry.centreY;
      state.biteY = geometry.biteY;
      state.widthPx = geometry.widthPx;
      state.gapPx = geometry.gapPx;
      state.rollRad = geometry.rollRad;
      state.open01 = open01;
      state.r = r;
      state.smile01 = smileTarget;
      state.yaw = euler.yaw;
      state.pitch = euler.pitch;
      state.poly = rawPoly;
      state.started = true;
    } else {
      state.centreX = lerpTowards(state.centreX, geometry.centreX, TRYON_TUNING.alphaPosition);
      state.centreY = lerpTowards(state.centreY, geometry.centreY, TRYON_TUNING.alphaPosition);
      state.biteY = lerpTowards(state.biteY, geometry.biteY, TRYON_TUNING.alphaPosition);
      state.widthPx = lerpTowards(state.widthPx, geometry.widthPx, TRYON_TUNING.alphaScale);
      state.gapPx = lerpTowards(state.gapPx, geometry.gapPx, TRYON_TUNING.alphaOpen);
      state.rollRad = lerpTowards(state.rollRad, geometry.rollRad, TRYON_TUNING.alphaPosition);
      state.open01 = lerpTowards(state.open01, open01, TRYON_TUNING.alphaOpen);
      state.r = lerpTowards(state.r, r, TRYON_TUNING.alphaOpen);
      state.smile01 = lerpTowards(state.smile01, smileTarget, TRYON_TUNING.alphaOpen);
      state.yaw = lerpTowards(state.yaw, euler.yaw, TRYON_TUNING.alphaPosition);
      state.pitch = lerpTowards(state.pitch, euler.pitch, TRYON_TUNING.alphaPosition);
      state.poly = state.poly.map((point, index) => ({
        x: lerpTowards(point.x, rawPoly[index]?.x ?? point.x, TRYON_TUNING.alphaPosition),
        y: lerpTowards(point.y, rawPoly[index]?.y ?? point.y, TRYON_TUNING.alphaPosition),
      }));
    }
    // Video px → stage px (the video is object-fit: cover over the stage).
    // The piece origin is the bite line (FIX_PLAN §1.3 step 3). The arch
    // width comes from the INNER-lip width (FABLE build) — the teeth span,
    // not the lip-corner span.
    const mapped = coverMap(state.centreX, state.biteY, latest.videoWidth, latest.videoHeight, size.width, size.height);
    const innerWidthPx = innerLipWidth(state.poly);
    const mouthWidthStagePx = innerWidthPx * mapped.scale;
    const pieceWidth = front6WidthRef.current;
    const scale = pieceWidth ? fitScale(mouthWidthStagePx * TRYON_TUNING.innerWidthFraction, pieceWidth) : 1;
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
    // Jaw from the measured mouth state (FABLE build, RESEARCH_FABLE
    // §4.3): the gap in millimetres × jawGapFraction × (1 − mouthSmile)
    // gives the lower-incisor drop, and the hinge geometry turns that
    // into a rotation. mouthSmile is the discriminator: a big smile
    // parts the lips without dropping the jaw (30 s: gap 23 mm, smile
    // 0.79 → ~2.7 mm), while a jaw-driven opening drops it (25 s: gap
    // 17 mm, smile 0.14 → ~8 mm). The jawOpen blendshape is NOT used
    // here — it reads ~0 in VIDEO mode while the mouth is wide open.
    // setJaw's scale is 0.12 rad per 1.0 open (piece.ts), so the
    // rotation is divided by 0.12 here.
    const dropMm = jawDropMm(state.gapPx, state.widthPx, state.smile01);
    setJaw(piece, jawRotationForDrop(dropMm) / 0.12);
    // Smile gate (FIX_PLAN §2.3): debounced hysteresis on the smoothed r,
    // yaw gate alongside. Fade the CANVAS element's CSS opacity — never the
    // shared materials — and only set group.visible = false once the
    // fade-out completes, so a hidden canvas costs no GPU.
    // Teeth confirmation is deliberately NOT passed to the gate in the
    // no-training build. The off-the-shelf model reads 0 teeth px on
    // ~half the open-mouth frames of Haleem's real video (verified
    // offline: 16 of 34 frames at 1 fps read 0, max 129; live WASM runs
    // read 0–67) even while the mouth is wide open and smiling — so a
    // teeth-gated show/hide hides the grillz while he is smiling, which
    // is worse than the lip-ratio gate alone. The mask instead drives
    // only the stencil below, where a miss is fail-open (no clipping)
    // rather than a hidden try-on. When fine-tuned weights land, pass
    // the teeth signal back in here — the gate machinery and its tests
    // already support it (fit.test.ts).
    const nowMs = performance.now();
    const yawOk = Math.abs(state.yaw) <= TRYON_TUNING.maxYawRad;
    const presence = presenceRef.current;
    gateRef.current = updateSmileGate(gateRef.current, {
      r: state.r,
      facePresent: true,
      yawOk,
      nowMs,
    });
    const gate = gateRef.current;
    let opacity = 0;
    if (gate.state === 'visible') opacity = 1;
    else if (gate.state === 'fading-in') opacity = Math.min(1, (nowMs - gate.transitionAtMs) / TRYON_TUNING.fadeInMs);
    else if (gate.state === 'fading-out') opacity = Math.max(0, 1 - (nowMs - gate.transitionAtMs) / TRYON_TUNING.fadeOutMs);
    gl.domElement.style.opacity = String(opacity);
    group.visible = gate.state !== 'hidden';
    // Inner-lip polygon stencil (FABLE build): clip cap fragments outside
    // the actual mouth opening. The polygon IS the teeth boundary, so this
    // is exact lip occlusion — no gold on lips, and a closed mouth
    // collapses the polygon to a line, so the grillz clip away even if
    // the gate lags. On whenever the grillz are not hidden; it no longer
    // depends on the teeth mask (the off-the-shelf model reads 0 on half
    // the live-video frames, so a mask-gated stencil would flicker).
    // The segmenter still runs for the readout + debug overlay — it is
    // diagnostics now, not part of the render path.
    const stencilOn = gate.state !== 'hidden';
    const poly = stencilUniforms.uStencilPoly.value as THREE.Vector2[];
    for (let index = 0; index < 20; index++) {
      const point = state.poly[index];
      if (point) poly[index].set(point.x, point.y);
    }
    if (state.poly[0]) poly[20].set(state.poly[0].x, state.poly[0].y);
    stencilUniforms.uStencilEnabled.value = stencilOn ? 1 : 0;
    stencilUniforms.uVideoSize.value.set(latest.videoWidth, latest.videoHeight);
    stencilUniforms.uStageSize.value.set(size.width, size.height);
    stencilUniforms.uCoverScale.value = mapped.scale;
    stencilUniforms.uCoverOffset.value.set(
      (size.width - latest.videoWidth * mapped.scale) / 2,
      (size.height - latest.videoHeight * mapped.scale) / 2,
    );
    stencilUniforms.uDpr.value = gl.getPixelRatio();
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
      segStatus: segmenterStatusRef.current,
      segMs: segStatsRef.current.ms,
      segRuns: segmenterRef.current?.runs ?? 0,
      segTeethPx: segStatsRef.current.teethPx,
      teethPresence: presence.state,
      stencilOn,
      jawDropMm: dropMm,
      innerWidthPx: innerWidthPx,
    };
    crashTelemetry.noteGateState(gate.state);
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
  // Latest teeth mask, shared by the piece (presence signal) and the debug
  // overlay (mask drawing) — both read it from this ref, never state.
  const maskRef = useRef<TeethMaskResult | null>(null);
  return (
    <>
      <Canvas
        orthographic
        // CRASH_FIX: dpr capped at 1.5, not 2. The stage is ~700 CSS px
        // wide, so 1.5 still supersamples; 2.0 cost ~25 MB more GPU
        // (MSAA colour + depth + resolve at 1400x1700) for no visible
        // difference on gold caps. The stencil is computed in video px,
        // so correctness is unaffected.
        dpr={[1, 1.5]}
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
          // CRASH_FIX telemetry: a lost GL context is the other way this
          // page can die on a phone (GPU-process kill). Record it so the
          // next crash's heartbeat says whether the context died first.
          // preventDefault lets the browser attempt a restore.
          gl.domElement.addEventListener('webglcontextlost', (event) => {
            event.preventDefault();
            crashTelemetry.noteContextLost();
            crashTelemetry.noteError('webglcontextlost');
            crashTelemetry.flush();
          });
          gl.domElement.addEventListener('webglcontextrestored', () => {
            crashTelemetry.noteError('webglcontextrestored');
            crashTelemetry.flush();
          });
        }}
      >
        <CameraLookAt />
        <TryOnPiece videoRef={videoRef} resultRef={resultRef} uiRef={uiRef} maskRef={maskRef} onPieceMeasured={onPieceMeasured} />
      </Canvas>
      <TryOnDebugOverlay videoRef={videoRef} resultRef={resultRef} maskRef={maskRef} active={debug} />
    </>
  );
}
