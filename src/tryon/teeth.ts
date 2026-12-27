import * as THREE from 'three';
import type { ToothCustomization } from '../lib/types';
import { capShape, dressTooth, toothLook } from '../components/three/redesign/dress';
import { lookFor } from '../components/three/redesign/look';
import { layLetters, layPhoto, type Shaped } from '../components/three/redesign/overlays';
import { loadInscriptionFont } from '../components/three/inscriptions';
import { loadPhoto, photoRuns } from '../components/three/photoDecals';
import { buildPiece, setJaw, type Piece, type ToothSlot } from '../components/three/redesign/piece';
import { capGeo } from '../components/three/redesign/sculpt';
import type { Inscription, RenderSpec } from '../lib/renderSpec';
import { toothCustomization } from '../lib/toothCustomization';
import { FRONT_SIX } from './tryable';

// Pictures of a design's teeth for the try-on: each cap the builder would show,
// on its own, seen from straight in front of that tooth, on nothing. The try-on
// lays them over the customer's own teeth.

export const CELL = { w: 200, h: 224, pad: 4 } as const;
const W = CELL.w - 2 * CELL.pad;
const H = CELL.h - 2 * CELL.pad;

/** Where a tooth's picture sits against its plain cap: a fang or a charm reaches past it (shares of the cap's size). */
export type ToothPicture = { iced: boolean; left: number; top: number; right: number; bottom: number } | null;
export type TeethSheet = { canvas: HTMLCanvasElement; teeth: ToothPicture[] };

const LAYER = 7;

type Bounds = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
const empty = (): Bounds => ({ x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity });
const point = new THREE.Vector3();
function grow(b: Bounds, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) {
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(matrix);
    b.x0 = Math.min(b.x0, point.x);
    b.x1 = Math.max(b.x1, point.x);
    b.y0 = Math.min(b.y0, point.y);
    b.y1 = Math.max(b.y1, point.y);
    b.z0 = Math.min(b.z0, point.z);
    b.z1 = Math.max(b.z1, point.z);
  }
}

export class TeethPainter {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera();
  private piece: Piece;
  private gap = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ colorWrite: false }));

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W * 2, H * 2, false);
    this.renderer.setClearColor(0, 0);
    // As the builder's canvas draws.
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const look = lookFor(this.renderer);
    this.scene.environment = look.studioEnv;
    this.piece = buildPiece(look);
    // Jaw open: the lower teeth never shade or cover the upper ones.
    setJaw(this.piece, 1);
    this.scene.add(this.piece.root);
    this.camera.layers.set(LAYER);
    this.gap.layers.set(LAYER);
    this.gap.renderOrder = -1;
    this.scene.add(this.gap);
  }

  /** The design's top six, side by side. Letters are laid across them as in the builder. */
  async paint(customizations: Record<number, ToothCustomization>, inscriptions: Inscription[] = [], photo: string | null = null): Promise<TeethSheet> {
    const look = lookFor(this.renderer);
    const looks = this.piece.teeth.map((_, index) => toothLook(customizations[index]));
    this.piece.teeth.forEach((slot, index) => {
      slot.overlay.clear();
      dressTooth(slot, look, looks[index]);
    });
    const shaped = (index: number): Shaped[] => {
      const slot = this.piece.teeth[index];
      const t = looks[index];
      return slot && t ? [{ slot, ...capShape(slot, t) }] : [];
    };
    await Promise.all(inscriptions.map((inscription) => loadInscriptionFont(inscription.font)));
    inscriptions.forEach((inscription) => layLetters(this.piece, look, inscription.teeth.flatMap(shaped), inscription, customizations[inscription.teeth[0]]?.metal ?? 'yellow'));
    const pictured = looks.flatMap((t, index) => (t?.type === 'photo' ? [index] : []));
    if (pictured.length) {
      const image = await loadPhoto(photo);
      photoRuns(pictured).forEach((run) => layPhoto(this.piece, look, run.flatMap(shaped), image));
    }
    this.scene.updateMatrixWorld(true);

    const canvas = document.createElement('canvas');
    canvas.width = CELL.w * FRONT_SIX.length;
    canvas.height = CELL.h;
    const context = canvas.getContext('2d')!;
    context.imageSmoothingQuality = 'high';
    // Left to right as the camera sees them.
    const order = [...FRONT_SIX].sort((a, b) => this.at(a).x - this.at(b).x);
    const teeth = order.map((index, column): ToothPicture => {
      const slot = this.piece.teeth[index];
      const t = looks[index];
      if (!t) return null;
      const box = this.shoot(slot, capGeo(slot.def, capShape(slot, t).rise));
      context.drawImage(this.renderer.domElement, column * CELL.w + CELL.pad, CELL.pad, W, H);
      return { iced: t.type === 'iced', ...box };
    });
    return { canvas, teeth };
  }

  /** Gives the graphics memory back: the pictures are drawn once. */
  dispose() {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  private at(index: number) {
    return this.piece.teeth[index].cap.getWorldPosition(new THREE.Vector3());
  }

  /** Draws one tooth filling the canvas; says how far it reaches past its plain cap. */
  private shoot(slot: ToothSlot, plain: THREE.BufferGeometry) {
    const out = slot.out.clone().setY(0).normalize();
    const centre = slot.cap.getWorldPosition(new THREE.Vector3());
    this.camera.position.copy(centre).addScaledVector(out, 5);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(centre);
    this.camera.updateMatrixWorld(true);
    const view = this.camera.matrixWorldInverse;

    const own = empty();
    grow(own, plain, new THREE.Matrix4().multiplyMatrices(view, slot.cap.matrixWorld));
    const all = { ...own };
    const parts: THREE.Object3D[] = [];
    [slot.cap, slot.overlay].forEach((root) =>
      root.traverse((child) => {
        parts.push(child);
        const mesh = child as THREE.Mesh;
        // Stones sit within their cap; everything else may reach past it.
        if (mesh.isMesh && !(mesh as THREE.InstancedMesh).isInstancedMesh) grow(all, mesh.geometry, new THREE.Matrix4().multiplyMatrices(view, mesh.matrixWorld));
      }),
    );
    parts.forEach((part) => part.layers.enable(LAYER));
    // An open face shows the customer's own tooth: the tooth's shape hides the inside of the cap and draws nothing itself.
    this.gap.geometry = slot.resin.geometry;
    slot.resin.matrixWorld.decompose(this.gap.position, this.gap.quaternion, this.gap.scale);
    this.gap.updateMatrixWorld(true);
    this.camera.left = all.x0;
    this.camera.right = all.x1;
    this.camera.top = all.y1;
    this.camera.bottom = all.y0;
    this.camera.near = -all.z1 - 0.5;
    this.camera.far = -all.z0 + 0.5;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    parts.forEach((part) => part.layers.disable(LAYER));
    const w = own.x1 - own.x0;
    const h = own.y1 - own.y0;
    return { left: (own.x0 - all.x0) / w, right: (all.x1 - own.x1) / w, top: (all.y1 - own.y1) / h, bottom: (own.y0 - all.y0) / h };
  }
}

/** The top six of a design, drawn once. */
export async function paintDesign(design: { spec: Pick<RenderSpec, 'teeth' | 'cut' | 'fangs' | 'inscriptions'>; toothPhoto?: string | null }): Promise<TeethSheet> {
  const painter = new TeethPainter();
  try {
    const { spec } = design;
    const teeth = Object.fromEntries(spec.teeth.map((tooth) => [tooth.index, toothCustomization(tooth, spec, tooth.index)]));
    return await painter.paint(teeth, spec.inscriptions, design.toothPhoto ?? null);
  } finally {
    painter.dispose();
  }
}
