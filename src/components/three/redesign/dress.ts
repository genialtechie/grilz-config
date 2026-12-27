import * as THREE from 'three';
import { DEFAULT_TOOTH, type CharmId, type FaceCutId, type GemId, type GemLayoutId, type KaratId, type MetalId, type OpalId, type PvdColorId, type SettingId, type ShapeId, type ShapeLook, type StyleId } from '../../../lib/renderSpec';
import type { ToothCustomization } from '../../../lib/types';
import { buildCharm } from './charms';
import type { Finish, Look } from './look';
import { noRaycast, type ToothSlot } from './piece';
import { faceCut } from './faceCuts';
import { buildShape, shapeCapMask } from './shapes';
import { beadGeo, capGeo, centreGemGeo, fangOf, gemGeo, maskTex, RIM, rimGeo, SIDE, sharedPatch, stoneLayout, TUBE, WIN, type ToothDef } from './sculpt';

// Dressing a tooth (a port of dress() in docs/redesign/prototype/src/40-scene.js):
// its cap, finish, stones and panels, from what the builder asks the 3D view
// to draw for that tooth (ToothCustomization, made from the RenderSpec).

/** The stones and their beads hang in a group with the old model's name: captures that leave stones out find them by it. */
export const STONES = 'diamond_stones';
/** The opal and photo panels sit this far in from the cap's edge (mm), each inside a gold rim. */
export const OPAL_INSET = 0.95;
export const PHOTO_INSET = 0.5;

/** One tooth's design in the prototype's terms. */
export type ToothLook = {
  metal: MetalId;
  karat: KaratId;
  type: 'plain' | 'iced' | 'photo';
  /** The finish on a plain cap; 'open' on any cap (an iced open face is a frame of stones); 'opal' on a plain or iced cap. */
  style: Finish | 'open' | 'opal';
  opal: OpalId;
  /** A PVD colour coat (MAG-210), free: the cap is coated in this colour, and on an iced cap the rims and beads too. Null = bare metal. */
  pvd: PvdColorId | null;
  setting: SettingId;
  /** A coloured stone on an iced tooth: one in the centre, or every stone. */
  gem: { id: GemId; layout: GemLayoutId } | null;
  /** A heart, star or cross, and how it is made. */
  shape: { id: ShapeId; look: ShapeLook } | null;
  /** A pattern cut into the metal over the whole face. */
  faceCut: FaceCutId | null;
  fang: boolean;
  cut: 'deep' | 'permanent';
  /** A one-of-one charm on the face. */
  charm: CharmId | null;
};

const STYLE: Record<StyleId, ToothLook['style']> = {
  solid: 'solid',
  'open-face': 'open',
  'diamond-cut': 'cut',
  'diamond-dust': 'dust',
  engraving: 'engr',
  opals: 'opal',
};

/** What a tooth wears, or null for a bare tooth (not in the set). */
export function toothLook(customization: ToothCustomization | undefined): ToothLook | null {
  if (!customization || customization.material === 'default') return null;
  const type = customization.hasDiamonds ? 'iced' : customization.photo ? 'photo' : 'plain';
  return {
    metal: customization.metal ?? (customization.material === 'gold' ? 'yellow' : 'silver'),
    karat: customization.karat ?? DEFAULT_TOOTH.karat,
    type,
    style: customization.style ? STYLE[customization.style] : 'solid',
    opal: customization.opal ?? 'white',
    // toothCustomization already keeps it off photo teeth; the cap is coated in it (look.ts).
    pvd: customization.pvd ?? null,
    setting: customization.setting ?? 'honeycomb',
    gem: type === 'iced' ? customization.gem ?? null : null,
    shape: type === 'iced' ? null : customization.shape ?? null,
    faceCut: type === 'iced' ? null : customization.faceCut ?? null,
    fang: Boolean(customization.fang),
    cut: customization.cut === 'permanent' ? 'permanent' : 'deep',
    charm: customization.charm ?? null,
  };
}

/** The shape a dressed tooth's cap follows (a fang on a canine), and how its edge arches. */
export function capShape(slot: ToothSlot, t: ToothLook): { def: ToothDef; rise: number } {
  return { def: t.fang ? fangOf(slot.def) : slot.def, rise: SIDE[t.cut] };
}

function instanced(geometry: THREE.BufferGeometry, material: THREE.Material, list: THREE.Matrix4[]) {
  const im = new THREE.InstancedMesh(geometry, material, list.length);
  list.forEach((m, n) => im.setMatrixAt(n, m));
  im.instanceMatrix.needsUpdate = true;
  // The instances spread over the whole tooth; the mesh's own bounds would be one stone.
  im.frustumCulled = false;
  // A tap on a stone is a tap on its tooth, right under it.
  im.raycast = noRaycast;
  return im;
}

function clearDeco(slot: ToothSlot) {
  if (!slot.deco) return;
  slot.cap.remove(slot.deco);
  // Geometry and materials are shared and kept; only the stones' own instance buffers go.
  slot.deco.traverse((child) => {
    if (child instanceof THREE.InstancedMesh) child.dispose();
  });
  slot.deco = null;
}

/**
 * Dresses one tooth: its cap, finish, stones and panels. Returns whether
 * anything changed (a tooth already dressed this way is left as it is).
 */
export function dressTooth(slot: ToothSlot, look: Look, t: ToothLook | null): boolean {
  if (!t) {
    if (slot.key === 'bare') return false;
    slot.key = 'bare';
    clearDeco(slot);
    slot.cap.visible = false;
    slot.cap.raycast = noRaycast;
    slot.spots = [];
    return true;
  }
  const { def, rise } = capShape(slot, t);
  const key = [def.join('_'), rise, t.metal, t.karat, t.type, t.style, t.opal, t.pvd ?? '', t.setting, t.gem ? `${t.gem.id}-${t.gem.layout}` : '', t.shape ? `${t.shape.id}-${t.shape.look}` : '', t.faceCut ?? '', t.charm ?? ''].join('|');
  if (slot.key === key) return false;
  slot.key = key;
  clearDeco(slot);
  slot.spots = [];
  const cap = slot.cap;
  cap.visible = true;
  // The cap takes taps (a fang reaches past the clear tooth under it).
  cap.raycast = THREE.Mesh.prototype.raycast;
  cap.geometry = capGeo(def, rise);
  const gold = look.matFor(t.metal, t.karat, 'solid');
  const plain = t.type === 'plain';
  const iced = t.type === 'iced';
  // Rims and the beads that hold stones wear the tooth's coat, open faces included.
  const frame = t.pvd ? look.matFor(t.metal, t.karat, 'solid', null, t.pvd) : gold;
  // A standalone shape has no cap behind it, so no frame either.
  const open = t.style === 'open' && t.type !== 'photo' && t.shape?.look !== 'piece';
  // Iced opal: a solid cap, one ring of stones round the frame as on an iced open face, the opal in the window.
  const icedOpal = iced && t.style === 'opal';
  const deco = new THREE.Group();
  deco.name = 'tooth_finish';
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const x = new THREE.Mesh(g, m);
    x.raycast = noRaycast;
    deco.add(x);
    return x;
  };
  const finish: Finish = plain && (t.style === 'cut' || t.style === 'dust' || t.style === 'engr') ? t.style : 'solid';
  cap.material = look.matFor(t.metal, t.karat, finish, (t.shape && shapeCapMask(def, rise, slot.upper, t.shape.id, t.shape.look)) ?? (open ? maskTex(def, rise) : null), t.pvd, t.faceCut && faceCut(def, t.faceCut));
  // Kept, to put back after the tooth has shown as picked.
  cap.userData.dressed = cap.material;
  if (open) mesh(rimGeo(def, rise, WIN, 0.15), frame);
  if (iced) {
    const layout = stoneLayout(def, rise, t.setting, open || icedOpal, t.gem?.layout === 'centre');
    const stones = new THREE.Group();
    stones.name = STONES;
    stones.add(instanced(gemGeo, t.gem?.layout === 'full' ? look.gemMat(t.gem.id) : look.diamondMat, layout.stones));
    if (layout.centre && t.gem) stones.add(instanced(centreGemGeo, look.gemMat(t.gem.id), [layout.centre]));
    if (layout.beads.length) stones.add(instanced(beadGeo, frame, layout.beads));
    deco.add(stones);
    mesh(rimGeo(def, rise, RIM, TUBE), frame);
    slot.spots = layout.spots;
  }
  if (plain && t.style === 'opal') {
    mesh(sharedPatch(def, rise, OPAL_INSET, 0.1), look.opalMat(t.opal));
    mesh(rimGeo(def, rise, OPAL_INSET, 0.16), frame);
  }
  if (icedOpal) {
    // The opal fills the open face's window, inside the ring of stones, with the same thin inner rim.
    mesh(sharedPatch(def, rise, WIN, 0.1), look.opalMat(t.opal));
    mesh(rimGeo(def, rise, WIN, 0.15), frame);
  }
  // The picture itself is laid across the whole run of photo teeth (overlays.ts); the rim is the tooth's own.
  if (t.type === 'photo') mesh(rimGeo(def, rise, PHOTO_INSET, 0.13), gold);
  if (t.shape) {
    const metal = look.matFor(t.metal, t.karat, 'solid', null, t.pvd);
    buildShape(def, rise, slot.upper, t.shape.id, t.shape.look, metal).forEach((part) => {
      part.raycast = noRaycast;
      deco.add(part);
    });
  }
  if (t.charm) deco.add(buildCharm(def, slot.upper, t.charm, look, gold));
  cap.add(deco);
  slot.deco = deco;
  return true;
}
