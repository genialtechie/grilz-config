import type { FaceLandmarker } from '@mediapipe/tasks-vision';
import { faceFinder, findFace } from './faces';
import { Mirror } from './mirror';
import { fitRow, gapBetween, level, readMouth, smileQuality, snapRow, toothLight, type Level, type Maps } from './mouth';
import type { TeethSheet } from './teeth';
import { pitchOf, Tracker, yawOf, type Face } from './track';

// One try-on: the camera or a photo in, the design on their teeth out. Every frame stays in this page's memory.

/** What to tell them while the teeth aren't found yet. */
export type Prompt = 'wait' | 'face' | 'closer' | 'straight' | 'smile' | 'bigger' | 'hold';
export type SessionEvents = { onPrompt: (prompt: Prompt) => void; onFitted: () => void };
export type Shot = { blob: Blob; kind: 'photo' | 'video' };

export const LONGEST_VIDEO_MS = 15_000;
const GOOD_SMILE = 0.72;
const GOOD_SMILE_IN_A_PHOTO = 0.45;
/** The camera's frame is copied no bigger than this. */
const FRAME_MAX = 1280;

type Smile = { quality: number; mouth: Level; maps: Maps; face: Face; frame: HTMLCanvasElement };

const copyOf = (source: HTMLCanvasElement) => {
  const copy = document.createElement('canvas');
  copy.width = source.width;
  copy.height = source.height;
  copy.getContext('2d')!.drawImage(source, 0, 0);
  return copy;
};

export const videoType = () =>
  typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype) ? null : (['video/mp4', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type)) ?? null);

export class TryOnSession {
  private mirror = new Mirror();
  /** What they see. */
  readonly canvas = this.mirror.canvas;
  /** What a photo saves and a video records: the same picture, signed. */
  private print = document.createElement('canvas');
  private paper = this.print.getContext('2d', { alpha: false })!;
  private frame = document.createElement('canvas');
  private frameContext = this.frame.getContext('2d', { alpha: false })!;
  private stream: MediaStream | null = null;
  private finder: FaceLandmarker | null = null;
  private still = false;
  private running = 0;
  private lastTime = -1;
  private smiles: Smile[] = [];
  private firstSmile = 0;
  private worn: { tracker: Tracker; light: number; tint: number[] } | null = null;
  private best = 0;
  private lastTry = 0;
  private nudged = false;
  private recorder: MediaRecorder | null = null;

  constructor(
    private video: HTMLVideoElement,
    private signature: string,
    private events: SessionEvents,
  ) {}

  wear(sheet: TeethSheet) {
    this.mirror.wear(sheet);
    if (this.still && this.worn) this.redraw();
  }

  private size(width: number, height: number) {
    for (const canvas of [this.canvas, this.print]) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  /** Must follow a tap or the end of one: browsers ask for the camera only then. Rejects as getUserMedia does. */
  async startCamera() {
    this.reset();
    const run = ++this.running;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    if (run !== this.running) return stream.getTracks().forEach((track) => track.stop());
    this.stream = stream;
    this.still = false;
    this.video.srcObject = stream;
    await this.video.play();
    // Tall as a story on a phone; a laptop's wide camera keeps more of itself.
    const wide = this.video.videoWidth > this.video.videoHeight && window.innerWidth > window.innerHeight;
    this.size(1080, wide ? 1350 : 1920);
    this.events.onPrompt('wait');
    const loop = (now: number) => {
      if (run !== this.running) return;
      if (this.video.readyState > 1 && this.video.currentTime !== this.lastTime) {
        this.lastTime = this.video.currentTime;
        this.freeze();
        this.step(now);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    const finder = await faceFinder();
    if (run === this.running) this.finder = finder;
  }

  /** True when the teeth were found in it. */
  async openPhoto(photo: ImageBitmap): Promise<boolean> {
    this.reset();
    const run = ++this.running;
    const s = Math.min(1, 1600 / Math.max(photo.width, photo.height));
    this.frame.width = Math.round(photo.width * s);
    this.frame.height = Math.round(photo.height * s);
    this.frameContext.drawImage(photo, 0, 0, this.frame.width, this.frame.height);
    this.size(this.frame.width, this.frame.height);
    this.still = true;
    this.events.onPrompt('wait');
    this.paint(null, performance.now());
    this.finder = await faceFinder();
    if (run !== this.running) return false;
    // The finder settles onto a new picture over a few looks.
    for (let i = 0; i < 4; i++) findFace(this.finder, this.frame, performance.now());
    for (let i = 0; i < 4 && !this.worn; i++) this.step(performance.now());
    if (this.worn) this.redraw();
    return Boolean(this.worn);
  }

  /** One frozen copy of each frame, so the face, the teeth and the picture always belong together. */
  private freeze() {
    const s = Math.min(1, FRAME_MAX / Math.max(this.video.videoWidth, this.video.videoHeight));
    const [w, h] = [Math.round(this.video.videoWidth * s), Math.round(this.video.videoHeight * s)];
    if (this.frame.width !== w || this.frame.height !== h) {
      this.frame.width = w;
      this.frame.height = h;
    }
    this.frameContext.drawImage(this.video, 0, 0, w, h);
  }

  private step(now: number) {
    const face = this.finder && findFace(this.finder, this.frame, now);
    if (this.finder && !this.worn) this.look(face, now);
    else if (face && this.worn) this.improve(face, now);
    this.paint(face, now);
  }
  private redraw() {
    for (let i = 0; i < 2; i++) this.step(performance.now());
  }

  private paint(face: Face | null, now: number) {
    const pose = face && this.worn ? this.worn.tracker.follow(this.frame, face, now) : null;
    this.mirror.draw(this.frame, face && pose && this.worn ? { ...this.worn, face, pose } : null, now);
    if (this.recorder) this.sign();
  }

  private sign() {
    const { width: w, height: h } = this.print;
    this.paper.drawImage(this.canvas, 0, 0);
    // Above where Instagram and TikTok put their own words.
    const size = Math.round(w * 0.034);
    this.paper.font = `600 ${size}px Geist, system-ui, sans-serif`;
    this.paper.textAlign = 'center';
    this.paper.shadowColor = 'rgba(0,0,0,.55)';
    this.paper.shadowBlur = size * 0.6;
    this.paper.fillStyle = '#fff';
    this.paper.fillText(this.signature, w / 2, h * 0.8);
    this.paper.shadowBlur = 0;
  }

  /** Waits for a smile worth fitting to. */
  private look(face: Face | null, now: number) {
    const { onPrompt } = this.events;
    if (!face) {
      this.smiles = [];
      return onPrompt('face');
    }
    const { L, R } = face;
    const mouth = gapBetween(L, 78, 308);
    if (mouth < (this.still ? 40 : 60)) return onPrompt('closer');
    if (!this.still && (Math.abs(yawOf(R)) > 0.24 || Math.abs(pitchOf(R)) > 0.45)) return onPrompt('straight');
    if (gapBetween(L, 13, 14) / mouth < 0.09) return onPrompt('smile');
    const flat = level(this.frame, L);
    const maps = readMouth(flat);
    const fit = fitRow(maps, true);
    const quality = fit ? smileQuality(fit, maps) : 0;
    if (quality < (this.still ? GOOD_SMILE_IN_A_PHOTO : GOOD_SMILE)) return onPrompt('bigger');
    if (!this.smiles.length) this.firstSmile = now;
    this.smiles.push({ quality, mouth: flat, maps, face, frame: copyOf(this.frame) });
    this.smiles.sort((a, b) => b.quality - a.quality).splice(3);
    onPrompt('hold');
    if (this.still || now - this.firstSmile > 700) this.choose();
  }

  private choose() {
    const fits = this.smiles.flatMap((smile) => {
      const fit = fitRow(smile.maps);
      return fit ? [{ smile, fit, quality: smileQuality(fit, smile.maps) }] : [];
    });
    this.smiles = [];
    const top = fits.sort((a, b) => b.quality - a.quality)[0];
    if (!top) return;
    this.settle(top.smile, top.fit.row, top.quality);
    this.events.onFitted();
  }

  private settle({ frame, face, mouth, maps }: Smile, row: number[], quality: number) {
    const boxes = snapRow(row, maps);
    this.worn = { tracker: new Tracker(frame, face, mouth, boxes, row[0]), ...toothLight(boxes, maps, mouth) };
    this.best = quality;
    this.lastTry = performance.now();
  }

  /** A clearer smile later on replaces the fit, unless they moved it by hand or are filming. */
  private improve(face: Face, now: number) {
    if (this.still || this.nudged || this.recorder || now - this.lastTry < 450) return;
    this.lastTry = now;
    const { L, R } = face;
    if (gapBetween(L, 13, 14) / gapBetween(L, 78, 308) < 0.12 || Math.abs(yawOf(R)) > 0.2) return;
    const mouth = level(this.frame, L);
    const maps = readMouth(mouth);
    const quick = fitRow(maps, true);
    if (!quick || smileQuality(quick, maps) < this.best * 1.05) return;
    const fit = fitRow(maps);
    const quality = fit ? smileQuality(fit, maps) : 0;
    if (fit && quality > this.best * 1.08) this.settle({ quality, mouth, maps, face, frame: this.frame }, fit.row, quality);
  }

  /** Fit again, from a new smile. */
  refit() {
    this.worn = null;
    this.smiles = [];
    this.nudged = false;
  }

  /** A finger's move, in the canvas's own pixels. */
  nudge(dx: number, dy: number) {
    if (!this.worn) return;
    const s = Math.max(this.canvas.width / this.frame.width, this.canvas.height / this.frame.height) * this.worn.tracker.scale;
    this.nudged = true;
    // Slower than the finger: a nudge is small.
    this.worn.tracker.move((dx / s) * 0.6, (dy / s) * 0.6);
    if (this.still) this.redraw();
  }
  pinch(by: number) {
    if (!this.worn) return;
    this.nudged = true;
    this.worn.tracker.resize(by);
    if (this.still) this.redraw();
  }

  takePhoto(): Promise<Shot> {
    this.sign();
    return new Promise((resolve, reject) => this.print.toBlob((blob) => (blob ? resolve({ blob, kind: 'photo' }) : reject(new Error('No picture'))), 'image/jpeg', 0.92));
  }

  /** Films until `stop` or the longest a video can be. */
  film(): { done: Promise<Shot>; stop: () => void } {
    const type = videoType()!;
    const chunks: Blob[] = [];
    this.sign();
    const stream = this.print.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8_000_000 });
    this.recorder = recorder;
    const stop = () => {
      if (recorder.state === 'recording') recorder.stop();
    };
    const timer = window.setTimeout(stop, LONGEST_VIDEO_MS);
    const done = new Promise<Shot>((resolve, reject) => {
      recorder.ondataavailable = (event) => event.data.size && chunks.push(event.data);
      recorder.onerror = () => reject(new Error('The video stopped'));
      recorder.onstop = () => {
        window.clearTimeout(timer);
        this.recorder = null;
        stream.getTracks().forEach((track) => track.stop());
        if (chunks.length) resolve({ blob: new Blob(chunks, { type }), kind: 'video' });
        else reject(new Error('Empty video'));
      };
    });
    recorder.start();
    return { done, stop };
  }

  private reset() {
    this.running++;
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.lastTime = -1;
    this.refit();
  }

  /** Turns the camera off and lets everything go. */
  close() {
    this.reset();
    this.mirror.dispose();
  }
}
