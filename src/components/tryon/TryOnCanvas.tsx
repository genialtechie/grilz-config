import { useEffect, useMemo, useRef, type MutableRefObject, type RefObject } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  blendshapeJawOpen,
  blendshapeSmile,
  coverMap,
  eulerFromMatrix,
  initialSmileGate,
  innerLipPolygon,
  innerLipWidth,
  landmarkTurnSign,
  lerpTowards,
  LM,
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
  TEETH_MODEL,
  updateTeethPresence,
  type TeethPresence,
  type TeethPresenceState,
} from '../../lib/tryon/teethFit';
import { blendTeethColour, goldFadeIn, mouthBox, priorStrength, type TeethColour } from '../../lib/tryon/teethGold';
import { loadTeethSegmenter, releaseTeethSegmenter, type TeethMaskResult, type TeethSegmenter } from '../../lib/tryon/teethSegmenter';
import { crashTelemetry } from '../../lib/tryon/crashTelemetry';
import type { LatestResult } from './useFaceTracker';
import { TryOnDebugOverlay } from './TryOnDebugOverlay';
import { TEETH_GOLD_FRAGMENT, TEETH_GOLD_VERTEX } from './teethGoldShader';

/**
 * The live grillz view — SNAP_REF build (Dec 17 2026). Its OWN <Canvas>
 * with a continuous render loop, layered transparently over the <video>;
 * the shared Scene is not touched.
 *
 * What changed, and why: the earlier builds rendered the builder's 3D
 * caps over the mouth and clipped them to the lips. On Haleem's phone
 * that read as blocks pasted on his face ("jokes") — the caps' shapes
 * and gaps were the model's, not his teeth's. His Snapchat reference
 * does something else: it recolours his REAL teeth pixels through a
 * teeth mask. This view now does that, in gold: one screen-space quad
 * over the mouth, whose shader (teethGoldShader.ts) masks to the actual
 * teeth and shades them as metal from each tooth's own luminance. There
 * is no 3D piece, no fit scale, no jaw hinge here any more — the teeth
 * themselves are the geometry, so the gold cannot float, cannot sit on
 * the lip, and the two rows cannot drift apart: they are wherever his
 * teeth are in this frame.
 *
 * The mask (teethGold.ts has the reasoning): inner-lip polygon x
 * segmenter prior x per-pixel colour. The segmenter is back in the
 * render path — as a soft prior and a colour calibration refreshed at
 * most every 500 ms, never as a per-frame dependency. If it has nothing
 * fresh to say (not loaded, failed, or it sees no teeth), no gold is
 * drawn: the failure direction is "hidden", never "gold on skin".
 *
 * Visibility (Haleem's rule, unchanged): hidden until he smiles. The
 * same debounced hysteresis gate on r = gap / width fades the canvas in
 * and out, with the yaw gate alongside. A closed mouth also collapses
 * the polygon, and closed lips are pink, so nothing draws even if the
 * gate lags.
 *
 * Camera: orthographic, 1 scene unit = 1 CSS pixel, origin at the stage
 * centre.
 */

export type TryOnUiState = {
  facePresent: boolean;
  /** Gold is actually being drawn: gate open AND a fresh prior with teeth. */
  visible: boolean;
  open01: number;
  jawOpenBlendshape: number | null;
  yawDeg: number;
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
  /** Inner-lip width in video px this frame (the teeth span). */
  innerWidthPx: number;
  /** Age of the teeth prior the shader is using, ms (null = none yet). */
  priorAgeMs: number | null;
  /** The running colour calibration (null = none yet). */
  colour: TeethColour | null;
};

/**
 * Polygon smoothing per frame. Faster than the old 0.35: the polygon is
 * no longer the visible edge (the colour test is), it only bounds the
 * mask — so it should track the lips closely, and a little jitter in it
 * does not show.
 */
const ALPHA_POLYGON = 0.6;
/** Minimum time between segmenter runs (CRASH_FIX: 500 ms, unchanged). */
const SEG_MIN_GAP_MS = 500;
/** How often the run loop checks whether a run is due. */
const SEG_TICK_MS = 125;

function CameraLookAt() {
  const camera = useThree((state) => state.camera);
  useEffect(() => {
    camera.lookAt(0, 0, 0);
  }, [camera]);
  return null;
}

/** Where landmarks 13 / 14 were, video px, when a segmenter run grabbed its frame. */
type PriorAnchor = { p13: { x: number; y: number }; p14: { x: number; y: number } };

function TeethGold({
  videoRef,
  resultRef,
  uiRef,
  maskRef,
  maskView,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  resultRef: RefObject<LatestResult | null>;
  uiRef: MutableRefObject<TryOnUiState>;
  /** Latest segmenter result (also read by the debug overlay). */
  maskRef: MutableRefObject<TeethMaskResult | null>;
  /** 0 = gold; 1 = the mask as flat green (`?mask`); 2 = the mask's parts (`?mask=parts`); 3 = raw model output (`?mask=prior`). */
  maskView: 0 | 1 | 2 | 3;
}) {
  const gl = useThree((state) => state.gl);
  const size = useThree((state) => state.size);
  const meshRef = useRef<THREE.Mesh>(null);

  // The prior texture: [teeth, lips] probabilities on the model's 224 grid
  // (the full frame, squashed), rewritten after each segmenter run.
  const priorTexture = useMemo(() => {
    const grid = TEETH_MODEL.inputSize;
    const texture = new THREE.DataTexture(new Uint8Array(grid * grid * 2), grid, grid, THREE.RGFormat, THREE.UnsignedByteType);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.colorSpace = THREE.NoColorSpace;
    texture.needsUpdate = true;
    return texture;
  }, []);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: TEETH_GOLD_VERTEX,
        fragmentShader: TEETH_GOLD_FRAGMENT,
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uVideo: { value: null as THREE.Texture | null },
          uPrior: { value: priorTexture },
          uPoly: { value: Array.from({ length: 21 }, () => new THREE.Vector2(0, 0)) },
          uVideoSize: { value: new THREE.Vector2(1, 1) },
          uStageSize: { value: new THREE.Vector2(1, 1) },
          uCoverScale: { value: 1 },
          uCoverOffset: { value: new THREE.Vector2(0, 0) },
          uDpr: { value: 1 },
          uLRef: { value: 0 },
          uPinkT: { value: 0 },
          uChromaOn: { value: 0 },
          uTint: { value: new THREE.Vector3(1, 1, 1) },
          uPriorOn: { value: 0 },
          uP13: { value: new THREE.Vector2(0, 0) },
          uP14: { value: new THREE.Vector2(0, 1) },
          uD13: { value: new THREE.Vector2(0, 0) },
          uD14: { value: new THREE.Vector2(0, 0) },
          uCentre: { value: new THREE.Vector2(0, 0) },
          uAxis: { value: new THREE.Vector2(1, 0) },
          uHalf: { value: 1 },
          uYaw: { value: 0 },
          uDebugMask: { value: 0 },
          uFade: { value: 0 },
        },
      }),
    [priorTexture],
  );

  // The live video as a texture. The raw sRGB values are what the shader
  // wants (NoColorSpace): it does display-space arithmetic and writes
  // display-space colour, so an untouched pixel matches the <video>.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.NoColorSpace;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    material.uniforms.uVideo.value = texture;
    return () => {
      material.uniforms.uVideo.value = null;
      texture.dispose();
    };
  }, [videoRef, material]);

  useEffect(
    () => () => {
      material.dispose();
      priorTexture.dispose();
    },
    [material, priorTexture],
  );

  useEffect(() => {
    material.uniforms.uDebugMask.value = maskView;
  }, [material, maskView]);

  // Smoothed state. The gate signals keep their old alphas; the polygon
  // moves faster (see ALPHA_POLYGON).
  const smooth = useRef({
    widthPx: 0,
    open01: 0,
    r: 0,
    yaw: 0,
    poly: [] as { x: number; y: number }[],
    started: false,
  });
  // The smile gate (FIX_PLAN §2.3): debounced, hysteresis, fading.
  const gateRef = useRef<SmileGate>(initialSmileGate);

  // Teeth segmenter. Loaded lazily once the camera is live — the 15 MB
  // model and the ORT runtime are never downloaded for a page whose
  // camera never starts. The run loop is a plain interval, not part of
  // the render loop: inference must never block a frame.
  const segmenterRef = useRef<TeethSegmenter | null>(null);
  const segmenterStatusRef = useRef<'off' | 'loading' | 'webgpu' | 'wasm' | 'unavailable'>('off');
  const presenceRef = useRef<TeethPresence>(initialTeethPresence);
  const maskRunRef = useRef({ inFlight: false, lastRunMs: 0 });
  const segStatsRef = useRef({ ms: null as number | null, teethPx: null as number | null });
  const colourRef = useRef<TeethColour | null>(null);
  const anchorRef = useRef<PriorAnchor | null>(null);
  // When gold last became drawable (gate open, fresh prior that shows
  // teeth) — the start of the fade-in. Null while it is not drawable.
  const goldSinceRef = useRef<number | null>(null);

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
    // CRASH_FIX, unchanged in substance: at most one run per 500 ms, one
    // in flight at a time, tensors disposed inside run(), and 3 failed
    // runs in a row disable the segmenter. The loop now TICKS every
    // 125 ms only so a run starts soon after it becomes due (the prior
    // is in the render path now, and a run that just missed a 500 ms
    // tick used to wait for the next one) — the 500 ms minimum gap, and
    // so the peak inference and allocation rate, is the same.
    const timer = window.setInterval(() => {
      const segmenter = segmenterRef.current;
      const video = videoRef.current;
      const now = performance.now();
      if (!segmenter || !video || !video.videoWidth) return;
      // No face, no inference.
      const latest = resultRef.current;
      const landmarks = latest?.result.faceLandmarks?.[0];
      if (!latest || !landmarks) return;
      if (maskRunRef.current.inFlight) return;
      if (now - maskRunRef.current.lastRunMs < SEG_MIN_GAP_MS) return;
      if (segmenter.failures >= 3) {
        window.clearInterval(timer);
        segmenterStatusRef.current = 'unavailable';
        crashTelemetry.noteSegUnavailable();
        return;
      }
      maskRunRef.current.inFlight = true;
      maskRunRef.current.lastRunMs = now;
      // Where the lips are in the frame this run is about to grab — the
      // shader moves the prior by how far they have travelled since.
      const anchor: PriorAnchor = {
        p13: { x: landmarks[LM.upperLip].x * latest.videoWidth, y: landmarks[LM.upperLip].y * latest.videoHeight },
        p14: { x: landmarks[LM.lowerLip].x * latest.videoWidth, y: landmarks[LM.lowerLip].y * latest.videoHeight },
      };
      void segmenter.run(video).then(
        (result) => {
          maskRunRef.current.inFlight = false;
          if (cancelled) return;
          maskRef.current = result;
          anchorRef.current = anchor;
          (priorTexture.image.data as Uint8Array).set(result.prior);
          priorTexture.needsUpdate = true;
          colourRef.current = blendTeethColour(colourRef.current, result.colour);
          presenceRef.current = updateTeethPresence(presenceRef.current, result.teethPx);
          segStatsRef.current = { ms: result.ms, teethPx: result.teethPx };
          crashTelemetry.noteSegRun(segmenter.backend, result.ms);
        },
        () => {
          maskRunRef.current.inFlight = false;
        },
      );
    }, SEG_TICK_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      segmenterRef.current?.dispose();
      segmenterRef.current = null;
      // CRASH_FIX: reset the loader memo so a later remount (stop /
      // start camera) creates a FRESH session.
      releaseTeethSegmenter();
    };
  }, [videoRef, resultRef, maskRef, priorTexture]);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const latest = resultRef.current;
    const video = videoRef.current;
    const landmarks = latest?.result.faceLandmarks?.[0];
    if (!latest || !landmarks || !video) {
      mesh.visible = false;
      gl.domElement.style.opacity = '0';
      gateRef.current = initialSmileGate;
      goldSinceRef.current = null;
      uiRef.current = { ...uiRef.current, facePresent: false, visible: false, gateState: 'hidden', r: 0 };
      return;
    }
    const uniforms = material.uniforms;
    const geometry = mouthGeometry(landmarks, latest.videoWidth, latest.videoHeight);
    const matrix = latest.result.facialTransformationMatrixes?.[0];
    const euler = matrix ? eulerFromMatrix(matrix.data) : { yaw: 0, pitch: 0, roll: 0 };
    const jawOpen = blendshapeJawOpen(latest.result.faceBlendshapes?.[0]?.categories);
    const smile = blendshapeSmile(latest.result.faceBlendshapes?.[0]?.categories);
    const rawPoly = innerLipPolygon(landmarks, latest.videoWidth, latest.videoHeight);
    const open01 = normaliseOpenScaled(geometry.gapPx, geometry.widthPx);
    const r = smileRatio(geometry.gapPx, geometry.widthPx);
    const state = smooth.current;
    if (!state.started) {
      state.widthPx = geometry.widthPx;
      state.open01 = open01;
      state.r = r;
      state.yaw = euler.yaw;
      state.poly = rawPoly;
      state.started = true;
    } else {
      state.widthPx = lerpTowards(state.widthPx, geometry.widthPx, TRYON_TUNING.alphaScale);
      state.open01 = lerpTowards(state.open01, open01, TRYON_TUNING.alphaOpen);
      state.r = lerpTowards(state.r, r, TRYON_TUNING.alphaOpen);
      state.yaw = lerpTowards(state.yaw, euler.yaw, TRYON_TUNING.alphaPosition);
      state.poly = state.poly.map((point, index) => ({
        x: lerpTowards(point.x, rawPoly[index]?.x ?? point.x, ALPHA_POLYGON),
        y: lerpTowards(point.y, rawPoly[index]?.y ?? point.y, ALPHA_POLYGON),
      }));
    }
    // Smile gate (FIX_PLAN §2.3): debounced hysteresis on the smoothed r,
    // yaw gate alongside. Fade the CANVAS element's CSS opacity.
    const nowMs = performance.now();
    const yawOk = Math.abs(state.yaw) <= TRYON_TUNING.maxYawRad;
    gateRef.current = updateSmileGate(gateRef.current, { r: state.r, facePresent: true, yawOk, nowMs });
    const gate = gateRef.current;
    let opacity = 0;
    if (gate.state === 'visible') opacity = 1;
    else if (gate.state === 'fading-in') opacity = Math.min(1, (nowMs - gate.transitionAtMs) / TRYON_TUNING.fadeInMs);
    else if (gate.state === 'fading-out') opacity = Math.max(0, 1 - (nowMs - gate.transitionAtMs) / TRYON_TUNING.fadeOutMs);
    gl.domElement.style.opacity = String(opacity);

    // The prior: how old, and how far the lips have moved since its frame.
    const prior = maskRef.current;
    const anchor = anchorRef.current;
    const colour = colourRef.current;
    const priorAgeMs = prior ? nowMs - prior.atMs : null;
    const strength = prior && anchor && colour && priorAgeMs !== null ? priorStrength(priorAgeMs) : 0;
    const drawing = gate.state !== 'hidden' && strength > 0;
    mesh.visible = drawing;
    // FIX ROUND: gold used to pop the moment the first prior with teeth
    // landed. It now ramps in over GOLD_FADE_IN_MS from that moment. The
    // ramp restarts whenever gold stops being drawable, and anything
    // odd gives 0 — hidden.
    const goldReady = drawing && prior !== null && prior.teethPx > 0;
    if (!goldReady) goldSinceRef.current = null;
    else if (goldSinceRef.current === null) goldSinceRef.current = nowMs;
    uniforms.uFade.value = goldFadeIn(goldSinceRef.current, nowMs);

    // Padded 20% of the mouth width: the shader's patch feathers out to 16%.
    const box = mouthBox(state.poly, 0.2);
    const innerWidthPx = innerLipWidth(state.poly);
    if (drawing && box && anchor && colour) {
      // The quad: the padded mouth box, video px → stage px (cover) →
      // scene units (origin at the stage centre, y up).
      const topLeft = coverMap(box.minX, box.minY, latest.videoWidth, latest.videoHeight, size.width, size.height);
      const bottomRight = coverMap(box.maxX, box.maxY, latest.videoWidth, latest.videoHeight, size.width, size.height);
      mesh.position.set((topLeft.x + bottomRight.x) / 2 - size.width / 2, size.height / 2 - (topLeft.y + bottomRight.y) / 2, 0);
      mesh.scale.set(Math.max(1, bottomRight.x - topLeft.x), Math.max(1, bottomRight.y - topLeft.y), 1);

      const poly = uniforms.uPoly.value as THREE.Vector2[];
      for (let index = 0; index < 20; index++) {
        const point = state.poly[index];
        if (point) poly[index].set(point.x, point.y);
      }
      if (state.poly[0]) poly[20].set(state.poly[0].x, state.poly[0].y);
      (uniforms.uVideoSize.value as THREE.Vector2).set(latest.videoWidth, latest.videoHeight);
      (uniforms.uStageSize.value as THREE.Vector2).set(size.width, size.height);
      uniforms.uCoverScale.value = topLeft.scale;
      (uniforms.uCoverOffset.value as THREE.Vector2).set(
        (size.width - latest.videoWidth * topLeft.scale) / 2,
        (size.height - latest.videoHeight * topLeft.scale) / 2,
      );
      uniforms.uDpr.value = gl.getPixelRatio();
      uniforms.uLRef.value = colour.lRef;
      uniforms.uPinkT.value = colour.pinkT;
      uniforms.uChromaOn.value = colour.chromaOn;
      (uniforms.uTint.value as THREE.Vector3).set(colour.tint[0], colour.tint[1], colour.tint[2]);
      uniforms.uPriorOn.value = strength;
      // Raw (unsmoothed) lip centres now vs. at the prior's frame.
      const p13x = landmarks[LM.upperLip].x * latest.videoWidth;
      const p13y = landmarks[LM.upperLip].y * latest.videoHeight;
      const p14x = landmarks[LM.lowerLip].x * latest.videoWidth;
      const p14y = landmarks[LM.lowerLip].y * latest.videoHeight;
      (uniforms.uP13.value as THREE.Vector2).set(p13x, p13y);
      (uniforms.uP14.value as THREE.Vector2).set(p14x, p14y);
      (uniforms.uD13.value as THREE.Vector2).set(p13x - anchor.p13.x, p13y - anchor.p13.y);
      (uniforms.uD14.value as THREE.Vector2).set(p14x - anchor.p14.x, p14y - anchor.p14.y);
      // Mouth frame from the polygon's corner points (78 → 308).
      const left = state.poly[0];
      const right = state.poly[10];
      const axisLength = Math.hypot(right.x - left.x, right.y - left.y) || 1;
      (uniforms.uCentre.value as THREE.Vector2).set((left.x + right.x) / 2, (left.y + right.y) / 2);
      (uniforms.uAxis.value as THREE.Vector2).set((right.x - left.x) / axisLength, (right.y - left.y) / axisLength);
      uniforms.uHalf.value = axisLength / 2;
      uniforms.uYaw.value = Math.max(-0.6, Math.min(0.6, state.yaw));
    }

    const presence = presenceRef.current;
    uiRef.current = {
      facePresent: true,
      // The hint follows what is actually drawn: the debounced gate AND a
      // fresh prior in which the segmenter saw teeth.
      visible: (gate.state === 'visible' || gate.state === 'fading-in') && strength > 0 && presence.state === 'present',
      open01: state.open01,
      jawOpenBlendshape: jawOpen,
      yawDeg: (state.yaw * 180) / Math.PI,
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
      innerWidthPx,
      priorAgeMs,
      colour,
    };
    crashTelemetry.noteGateState(gate.state);
  });

  return (
    <mesh ref={meshRef} visible={false} frustumCulled={false} material={material}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}

export function TryOnCanvas({
  videoRef,
  resultRef,
  uiRef,
  debug,
  maskView,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  resultRef: RefObject<LatestResult | null>;
  uiRef: MutableRefObject<TryOnUiState>;
  /** Landmark overlay on (FIX_PLAN §0): `?debug` or the open Test readout. */
  debug: boolean;
  /** `?mask`: the teeth mask as flat green (1); `?mask=parts`: its parts (2); `?mask=prior`: raw model output (3); else gold (0). */
  maskView: 0 | 1 | 2 | 3;
}) {
  // Latest segmenter result, shared by the gold layer (prior + presence)
  // and the debug overlay (mask drawing) — both read it from this ref.
  const maskRef = useRef<TeethMaskResult | null>(null);
  return (
    <>
      <Canvas
        orthographic
        // CRASH_FIX: dpr capped at 1.5, not 2 (less MSAA colour + depth
        // memory on the phone). The shader works in video px, so
        // correctness is unaffected.
        dpr={[1, 1.5]}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: false }}
        camera={{ position: [0, 0, 100], near: 0.1, far: 400 }}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        onCreated={({ gl }) => {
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
        <TeethGold videoRef={videoRef} resultRef={resultRef} uiRef={uiRef} maskRef={maskRef} maskView={maskView} />
      </Canvas>
      <TryOnDebugOverlay videoRef={videoRef} resultRef={resultRef} maskRef={maskRef} active={debug} />
    </>
  );
}
