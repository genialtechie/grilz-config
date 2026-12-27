import type { Prompt, Seen } from './analyst';
import { Mirror } from './mirror';
import { Playout } from './playout';
import type { TeethSheet } from './teeth';
import { takeWatcher, type Watcher } from './watcher';

// One try-on: the camera or a photo in, the design on their teeth out. Every frame stays in this page's memory.
// The page only shows frames; finding and following the teeth happens in the watcher's thread.

export type SessionEvents = { onPrompt: (prompt: Prompt) => void; onFitted: () => void };
export type Shot = { blob: Blob; kind: 'photo' | 'video' };
/** How it ran, for the funnel: frames shown and frames worked out a second, and whether it had its own thread. */
export type Pace = { shown: number; worked: number; ownThread: boolean };

export const LONGEST_VIDEO_MS = 15_000;
/** Camera frames held at once: enough for the longest wait. */
const HELD = 14;
/** The watcher's frames are no bigger than this. */
const FRAME_MAX = 1280;

export const videoType = () =>
  typeof MediaRecorder === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype) ? null : (['video/mp4', 'video/webm'].find((type) => MediaRecorder.isTypeSupported(type)) ?? null);

type FrameVideo = HTMLVideoElement & { requestVideoFrameCallback?: (run: () => void) => number };

export class TryOnSession {
  private mirror = new Mirror(HELD);
  /** What they see. */
  readonly canvas = this.mirror.canvas;
  /** What a photo saves and a video records: the same picture, signed. */
  private print = document.createElement('canvas');
  private paper = this.print.getContext('2d', { alpha: false })!;
  private stream: MediaStream | null = null;
  private watcher: Watcher | null = null;
  private starting: Promise<Watcher> | null = null;
  private playout = new Playout(HELD);
  private still = false;
  private running = 0;
  private id = 0;
  /** Frames up to this one belong to an earlier camera, photo or fit: what is said about them is dropped. */
  private past = 0;
  private asked = false;
  private showing: { slot: number; worn: Seen['worn'] | null } = { slot: 0, worn: null };
  private fitted = false;
  private recorder: MediaRecorder | null = null;
  private photoDone: ((seen: Seen) => void) | null = null;
  private count = { since: 0, shown: 0, worked: 0 };

  constructor(
    private video: HTMLVideoElement,
    private signature: string,
    private events: SessionEvents,
  ) {}

  wear(sheet: TeethSheet) {
    this.mirror.wear(sheet);
    if (this.still) this.redraw();
  }

  private size(width: number, height: number) {
    for (const canvas of [this.canvas, this.print]) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  private async listen() {
    this.starting ??= takeWatcher();
    try {
      this.watcher = await this.starting;
    } catch (error) {
      this.starting = null;
      throw error;
    }
    this.watcher.onSeen = (seen) => this.onSeen(seen);
    return this.watcher;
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

    const video = this.video as FrameVideo;
    let lastTime = -1;
    const take = () => {
      if (run !== this.running) return;
      if (video.readyState > 1 && video.currentTime !== lastTime) {
        lastTime = video.currentTime;
        this.take(performance.now());
      }
    };
    // Told of each new frame where the browser can, else asks on every repaint.
    const everyFrame = () => {
      if (run !== this.running) return;
      take();
      video.requestVideoFrameCallback!(everyFrame);
    };
    const tells = 'requestVideoFrameCallback' in video;
    if (tells) video.requestVideoFrameCallback!(everyFrame);
    const repaint = (now: number) => {
      if (run !== this.running) return;
      if (!tells) take();
      this.show(now);
      requestAnimationFrame(repaint);
    };
    requestAnimationFrame(repaint);
    await this.listen();
  }

  /** A new camera frame: held for showing, and handed to the watcher when it is free. */
  private take(now: number) {
    const { videoWidth: w, videoHeight: h } = this.video;
    if (!w) return;
    const id = ++this.id;
    // Places are counted in the watcher's pixels, so the held frame is too.
    const s = Math.min(1, FRAME_MAX / Math.max(w, h));
    const [fw, fh] = [Math.round(w * s), Math.round(h * s)];
    this.mirror.hold(id % HELD, this.video, fw, fh);
    this.playout.arrived(id, now);
    if (!this.watcher || this.asked) return;
    this.asked = true;
    const { watcher, running } = this;
    const copy = s < 1 ? createImageBitmap(this.video, { resizeWidth: fw, resizeHeight: fh }) : createImageBitmap(this.video);
    copy.then(
      (frame) => {
        if (running !== this.running) return frame.close();
        watcher.ask({ type: 'frame', id, now, frame, filming: Boolean(this.recorder) }, [frame]);
      },
      () => (this.asked = false),
    );
  }

  private onSeen(seen: Seen) {
    this.asked = false;
    if (seen.id > 0 && seen.id <= this.past) return;
    if (this.still) {
      if (seen.id > 0) this.photoDone?.(seen);
      if (seen.worn) this.showing = { slot: 0, worn: seen.worn };
      return this.redraw();
    }
    if (seen.id <= 0) return;
    this.count.worked++;
    this.playout.worked(seen, performance.now());
    if (seen.prompt && !this.fitted) this.events.onPrompt(seen.prompt);
    if (seen.fitted && !this.fitted) {
      this.fitted = true;
      this.count = { since: performance.now(), shown: 0, worked: 0 };
      this.events.onFitted();
    }
  }

  private lastShown = -1;
  private show(now: number) {
    const next = this.playout.show(now);
    if (!next || next.id === this.lastShown) return;
    this.lastShown = next.id;
    this.count.shown++;
    this.showing = { slot: next.id % HELD, worn: next.worn };
    this.redraw();
  }
  private redraw() {
    this.mirror.draw(this.showing.slot, this.showing.worn ?? null, performance.now());
    if (this.recorder) this.sign();
  }

  pace(): Pace {
    const seconds = Math.max(1, (performance.now() - this.count.since) / 1000);
    return { shown: Math.round(this.count.shown / seconds), worked: Math.round(this.count.worked / seconds), ownThread: Boolean(this.watcher?.ownThread) };
  }

  /** True when the teeth were found in it. */
  async openPhoto(photo: ImageBitmap): Promise<boolean> {
    this.reset();
    const run = ++this.running;
    const s = Math.min(1, 1600 / Math.max(photo.width, photo.height));
    const copy = document.createElement('canvas');
    copy.width = Math.round(photo.width * s);
    copy.height = Math.round(photo.height * s);
    copy.getContext('2d')!.drawImage(photo, 0, 0, copy.width, copy.height);
    this.size(copy.width, copy.height);
    this.still = true;
    this.mirror.hold(0, copy, copy.width, copy.height);
    this.showing = { slot: 0, worn: null };
    this.events.onPrompt('wait');
    this.redraw();
    const watcher = await this.listen();
    const frame = await createImageBitmap(copy);
    if (run !== this.running) return false;
    const seen = await new Promise<Seen>((resolve) => {
      this.photoDone = resolve;
      watcher.ask({ type: 'still', id: ++this.id, frame }, [frame]);
    });
    if (run !== this.running || !seen.worn) return false;
    this.fitted = true;
    this.events.onFitted();
    return true;
  }

  /** Just drawn: the picture is only there to copy until the browser shows it. */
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
  private drawAndSign() {
    this.mirror.draw(this.showing.slot, this.showing.worn ?? null, performance.now());
    this.sign();
  }

  /** Fit again, from a new smile. */
  refit() {
    this.past = this.id;
    this.fitted = false;
    this.playout.clear();
    this.watcher?.ask({ type: 'refit' });
  }

  /** A finger's move, in the canvas's own pixels. Slower than the finger: a nudge is small. */
  nudge(dx: number, dy: number) {
    const { videoWidth: w, videoHeight: h } = this.video;
    const from = this.still || !w ? 1 : Math.max(this.canvas.width / w, this.canvas.height / h) / Math.min(1, FRAME_MAX / Math.max(w, h));
    this.watcher?.ask({ type: 'nudge', dx: (dx / from) * 0.6, dy: (dy / from) * 0.6 });
  }
  pinch(by: number) {
    this.watcher?.ask({ type: 'pinch', by });
  }

  takePhoto(): Promise<Shot> {
    const exact = this.still ? null : this.playout.exact();
    if (exact) this.showing = { slot: exact.id % HELD, worn: exact.worn };
    this.drawAndSign();
    return new Promise((resolve, reject) => this.print.toBlob((blob) => (blob ? resolve({ blob, kind: 'photo' }) : reject(new Error('No picture'))), 'image/jpeg', 0.92));
  }

  /** Films until `stop` or the longest a video can be. */
  film(): { done: Promise<Shot>; stop: () => void } {
    const type = videoType()!;
    const chunks: Blob[] = [];
    this.drawAndSign();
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
    this.asked = false;
    this.lastShown = -1;
    this.refit();
  }

  /** Turns the camera off and lets everything go. */
  close() {
    this.reset();
    this.mirror.dispose();
    void this.starting?.then((watcher) => watcher.close()).catch(() => undefined);
  }
}
