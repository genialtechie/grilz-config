import * as THREE from 'three';
import type { FaceCutId, Inscription } from '../../../lib/renderSpec';
import { letterMaterial } from '../inscriptions';
import type { Look } from './look';
import { faceCut } from './faceCuts';
import { OPAL_INSET } from './dress';
import { beadGeo, capGeo, gemGeo, maskTex, RIM, rimGeo, sharedPatch, stoneLayout, TUBE, UPPER, warmFace, WIN, type Setting, type ToothDef } from './sculpt';

// Shader warm-up (MAG-246). A material's shader is compiled the first time it
// is drawn; on a mid-range Android (Samsung) that one compile is a visible
// freeze, and it lands the first time someone adds iced stones, an opal or a
// finish. The stones are instanced meshes, which is a different shader from a
// plain mesh of the same material. So, once the model is up, the shaders a
// design is likely to reach for are compiled ahead, off the user's tap.
//
// Nothing is drawn: the meshes sit in private scenes that are only compiled,
// one mesh per idle callback, so no single slice of idle time holds a long
// compile. The materials are the look's own (cached), so the compiled programs
// are the ones the real teeth use and the look is unchanged. A program lives as
// long as a material using it is not disposed (three counts uses per program),
// and the look's materials are cached for the renderer's life, so clearing a
// tooth does not release them. The warm meshes are kept only so a repeat call
// is a no-op; they do not hold the programs.

type Compiler = Pick<THREE.WebGLRenderer, 'compile'> & { compileAsync?: THREE.WebGLRenderer['compileAsync'] };
/** Runs one step when the browser is idle; returns a canceller. */
export type Idle = (step: () => void) => () => void;

const warmed = new WeakSet<object>();

/** How long one idle slice of synchronous steps may run, ms. */
export const SLICE_BUDGET_MS = 8;

/**
 * Runs steps from the queue, one idle slice at a time; a slice runs steps back to back until the budget is
 * spent (always at least one), so a slow idle source (a timer) doesn't stretch many small steps over minutes.
 * A throwing step is skipped. Returns a canceller; the queue is consumed as it goes.
 */
export function runSteps(queue: Array<() => void>, idle: Idle, budgetMs = SLICE_BUDGET_MS, now: () => number = () => performance.now()): () => void {
  let stop = () => {};
  let cancelled = false;
  const slice = () => {
    const start = now();
    do {
      const job = queue.shift();
      if (!job || cancelled) return;
      try {
        job();
      } catch {
        // Ignored: whoever needed this work then does it themselves.
      }
    } while (queue.length > 0 && !cancelled && now() - start < budgetMs);
    if (queue.length > 0 && !cancelled) stop = idle(slice);
  };
  stop = idle(slice);
  return () => {
    cancelled = true;
    stop();
  };
}

/** The meshes whose shaders are worth having ready: stones and beads (instanced), each finish, each opal, the charms' enamel and stones, a printed photo, letters, and the patterns the shop cuts (`cuts`). */
export function warmMeshes(look: Look, extra: THREE.Mesh[] = [], cuts: readonly FaceCutId[] = []): THREE.Mesh[] {
  const flat = new THREE.PlaneGeometry(0.001, 0.001);
  const gold = look.matFor('yellow', '10k', 'solid');
  const mask = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  mask.needsUpdate = true;
  const picture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  picture.needsUpdate = true;
  const letters: Inscription = { text: '', teeth: [], font: 'block', style: 'engraved', enamel: null };
  const rooms = { metal: look.metalEnv, sparkle: look.sparkleEnv };
  const meshes: THREE.Mesh[] = [
    // Instanced, as dress.ts draws them.
    new THREE.InstancedMesh(gemGeo, look.diamondMat, 1),
    new THREE.InstancedMesh(beadGeo, gold, 1),
    // Each cap finish.
    ...(['solid', 'cut', 'dust', 'engr'] as const).map((f) => new THREE.Mesh(flat, look.matFor('yellow', '10k', f))),
    // An open face's cut-away: a cap with an alpha mask is its own shader.
    new THREE.Mesh(flat, look.matFor('yellow', '10k', 'solid', mask)),
    // The three opals (physical, with a clear coat: the costliest compile).
    ...(['white', 'fire', 'blue'] as const).map((id) => new THREE.Mesh(flat, look.opalMat(id))),
    // Charms: enamel and cabochons share a physical shader, facets a standard one; a photo has a map.
    new THREE.Mesh(flat, look.enamelMat(0xffffff)),
    new THREE.Mesh(flat, look.facetMat(0xffffff)),
    // A cabochon has an emissive term, so it is not the enamel's program.
    new THREE.Mesh(flat, look.cabMat(0xffffff)),
    new THREE.Mesh(flat, look.photoMat(picture)),
    // Letters: one shader for all of them, another for enamel. Laid letters are disposed at every
    // keystroke; these two never are, so their programs live on and typing compiles nothing.
    new THREE.Mesh(flat, letterMaterial(letters, picture, rooms)),
    new THREE.Mesh(flat, letterMaterial({ ...letters, enamel: 'red' }, picture, rooms)),
    // Princess, pineapple and nugget: each is its own shader; which tooth it is on is only a uniform.
    ...cuts.map((id) => new THREE.Mesh(flat, look.matFor('yellow', '10k', 'solid', null, null, faceCut(UPPER[0], id)))),
    // The glow shell and the picked-tooth marks (GrillzModel's own materials).
    ...extra,
  ];
  meshes.forEach((m) => {
    m.frustumCulled = false;
  });
  return meshes;
}

/**
 * Compiles the warm meshes, one per idle step, once per renderer. Safe to call again; never throws
 * (a failed warm-up costs only the freeze it was meant to save). Resolves when all are done or cancelled.
 */
export function warmLook(gl: Compiler, look: Look, idle: Idle, extra: THREE.Mesh[] = [], cuts: readonly FaceCutId[] = []): { done: Promise<void>; cancel: () => void } {
  if (warmed.has(gl)) return { done: Promise.resolve(), cancel: () => {} };
  warmed.add(gl);
  const queue = warmMeshes(look, extra, cuts);
  const camera = new THREE.PerspectiveCamera();
  let stop = () => {};
  let cancelled = false;
  let resolveDone = () => {};
  const done = new Promise<void>((resolve) => {
    resolveDone = resolve;
    const step = () => {
      const mesh = queue.shift();
      if (!mesh || cancelled) return resolve();
      const scene = new THREE.Scene();
      scene.add(mesh);
      const next = () => {
        stop = idle(step);
      };
      try {
        if (gl.compileAsync) gl.compileAsync(scene, camera).then(next, next);
        else {
          gl.compile(scene, camera);
          next();
        }
      } catch {
        // Ignored: the shader then compiles when first drawn, as before.
        next();
      }
    };
    stop = idle(step);
  });
  return {
    done,
    cancel: () => {
      cancelled = true;
      stop();
      resolveDone();
    },
  };
}

/** How many steps presculptSteps returns. */
export const PRESCULPT_STEPS = 6;

/**
 * The pieces of one tooth's sculpting, as steps (a slice each), in the order a tap needs them. The
 * height map and reach come first (a step of their own, so no slice runs long): every setting, opal, open face, letter and photo shares them, and
 * they are most of the cost (about 100 ms for the first tooth, a few ms for the rest of a setting's
 * layout once they are warm). Everything is memoised, so a tap that gets there first loses nothing,
 * and doing a step twice is free. Fangs are not covered (a fang is its own shape).
 */
export function presculptSteps(def: ToothDef, rise: number, setting: Setting): Array<() => void> {
  return [
    () => warmFace(def, rise),
    () => capGeo(def, rise),
    () => {
      stoneLayout(def, rise, setting, false);
      rimGeo(def, rise, RIM, TUBE);
    },
    () => {
      stoneLayout(def, rise, setting, true);
      rimGeo(def, rise, WIN, 0.15);
    },
    () => {
      sharedPatch(def, rise, OPAL_INSET, 0.1);
      rimGeo(def, rise, OPAL_INSET, 0.16);
      sharedPatch(def, rise, WIN, 0.1);
    },
    () => maskTex(def, rise),
  ];
}
