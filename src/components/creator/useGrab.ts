import { useCallback, useEffect, useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

/** How far a drag goes before it counts (px). */
const SWIPE = 24;
/** A fling faster than this (px/ms) snaps in its direction whatever the distance. */
const FLING = 0.45;
/** A slow drag snaps when it covers this share of the panel's height (at least 48px). */
const SNAP_SHARE = 0.2;
/** A drag never pulls the panel's top above this (px from its offset parent). */
const TOP_MIN = 56;
/** The panel keeps at least this much of itself on screen while it is dragged down. */
const VISIBLE_MIN = 120;

const reduced = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** On a phone the sheet drags from anywhere on it; on a computer (fine pointer, wide
 * screen) only the handle and the heading start a drag, as before — a mouse drag
 * across the options is text selection, not a sheet gesture. */
const sheetDragAnywhere = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth < 900);

/** The element whose scroll the sheet gesture chains with: the options list in
 * build mode (`.tbody`), the after flow's body after Done — it has no `.tbody`,
 * its scrollable is `.after-body` — and the panel itself anywhere else (its
 * scrollTop is always 0, so a down-drag must never be mistaken for content
 * scrolling back up). */
const contentScroller = (el: HTMLElement): HTMLElement => (el.querySelector('.tbody, .after-body') as HTMLElement | null) ?? el;

/** The snap decision, pure so it can be tested without a pointer: `dy` is how far the
 * finger travelled (negative is up), `velocity` is px/ms at release (negative is up),
 * `height` the panel's height, `big` its state before the drag. */
export function snapSheet({ dy, velocity, height, big }: { dy: number; velocity: number; height: number; big: boolean }): boolean {
  if (Math.abs(velocity) >= FLING) return velocity < 0;
  const threshold = Math.max(48, height * SNAP_SHARE);
  if (dy <= -threshold) return true;
  if (dy >= threshold) return false;
  return big;
}

const clearDragStyles = (el: HTMLElement) => {
  el.style.top = '';
  el.style.bottom = '';
  el.style.height = '';
  el.style.overflow = '';
};

type Drag = {
  /** The pointer that owns this drag: a second finger's pointerdown mid-drag
   * must not overwrite the start, and its moves must not move the sheet. */
  pointerId: number;
  x: number;
  y: number;
  moved: boolean;
  onHandle: boolean;
  /** Started in the content, not on the handle or the heading. */
  fromContent: boolean;
  top: number;
  height: number;
  lastY: number;
  lastT: number;
  /** When the drag started (event timestamp, not wall clock: see below). */
  startT: number;
  velocity: number;
  inHScroll: boolean;
};

/**
 * A panel that grows (the lab's doorSize and traySize): drag it up for more room,
 * down to give the 3D its room back; the sheet follows the finger, then snaps to
 * the nearest detent — a fling snaps in its direction whatever the distance. A tap
 * on the handle toggles; Escape shrinks. The height change animates from where it was.
 * `handle` and `head` are CSS selectors inside the panel that start a drag; on a
 * phone, when the panel is minimized, a vertical drag from anywhere on it moves the
 * sheet and the content does not scroll. When the panel is big, the content scrolls
 * — except a downward drag that starts with the content already at the top, which
 * pulls the sheet down instead (as a phone sheet does). Horizontal scrollers,
 * buttons and fields keep their own gestures: a mostly-horizontal drag starting in
 * a scroller is left to it, and a drag that moves never taps a button.
 */
export function useGrab(panel: RefObject<HTMLElement | null>, big: boolean, setBig: (big: boolean) => void, handle: string, head: string) {
  const start = useRef<Drag | null>(null);
  const before = useRef<{ height: number; top: number } | null>(null);
  const resize = useCallback(
    (next: boolean) => {
      if (next === big) return;
      before.current = panel.current ? { height: panel.current.offsetHeight, top: panel.current.offsetTop } : null;
      setBig(next);
    },
    [big, panel, setBig],
  );

  // The snap animation: height and top, from where the finger left the panel (or
  // from its resting place on a tap) to where the new state puts it.
  useLayoutEffect(() => {
    const el = panel.current;
    const from = before.current;
    before.current = null;
    if (!el || from === null) return;
    clearDragStyles(el);
    const toHeight = el.offsetHeight;
    const toTop = el.offsetTop;
    if (reduced() || !el.animate) return;
    el.scrollTop = 0;
    el.animate(
      [
        { height: `${from.height}px`, top: `${from.top}px`, overflow: 'hidden' },
        { height: `${toHeight}px`, top: `${toTop}px`, overflow: 'hidden' },
      ],
      { duration: 340, easing: 'cubic-bezier(.2,.8,.2,1)' },
    );
  }, [big, panel]);

  // A sheet drag owns the gesture: keep the browser from taking it over for a
  // scroll (it cancels the pointer stream mid-drag otherwise). Before the drag
  // is claimed, only hold a downward drag that starts with the content at the
  // top; every other move is left to the content or its scroller. On the window
  // (capture) so it survives the panel mounting later than the hook.
  useEffect(() => {
    const onTouchMove = (event: TouchEvent) => {
      const s = start.current;
      const el = panel.current;
      if (!s || !el || !el.contains(event.target as Node)) return;
      const t = event.touches[0];
      if (!t) return;
      if (s.moved) {
        // The browser may already be scrolling (touchmove with
        // cancelable=false): cancelling then is ignored with a console warning,
        // so only hold the gesture when the event can still be cancelled.
        if (event.cancelable) event.preventDefault();
        return;
      }
      if (!big || !s.fromContent) return;
      const dy = t.clientY - s.y;
      const dx = t.clientX - s.x;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) return;
      // Only hold the gesture once the finger has clearly moved down (~12px):
      // a tap-sized wiggle must not claim it while the browser is still
      // deciding whether a scroll is starting.
      if (Math.abs(dy) < 12) return;
      const scroller = contentScroller(el);
      if (scroller.scrollTop <= 0 && event.cancelable) event.preventDefault();
    };
    window.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    return () => window.removeEventListener('touchmove', onTouchMove, { capture: true });
  }, [big, panel]);

  useEffect(() => {
    const claim = (s: Drag, el: HTMLElement) => {
      // From here the panel is top-anchored at a fixed height, so it follows the
      // finger instead of reflowing; bottom stays out of the way.
      el.style.top = `${s.top}px`;
      el.style.bottom = 'auto';
      el.style.height = `${s.height}px`;
      el.style.overflow = 'hidden';
    };
    const restore = (s: Drag, el: HTMLElement) => {
      // A drag that went nowhere: ease back to where the panel rests.
      const fromTop = el.style.top || `${s.top}px`;
      const fromHeight = el.style.height || `${s.height}px`;
      clearDragStyles(el);
      if (reduced() || !el.animate) return;
      el.animate(
        [
          { height: fromHeight, top: fromTop, overflow: 'hidden' },
          { height: `${el.offsetHeight}px`, top: `${el.offsetTop}px`, overflow: 'hidden' },
        ],
        { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' },
      );
    };
    const suppressClick = () => {
      // A drag that moved must not also tap what it started on (a tile, a build).
      const stop = (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        release();
      };
      const release = () => {
        window.removeEventListener('click', stop, true);
        window.removeEventListener('pointerdown', release, true);
      };
      window.addEventListener('click', stop, true);
      // The next finger down is a new gesture, not the drag's tap: it lifts the
      // swallow at once instead of waiting the timeout out.
      window.addEventListener('pointerdown', release, true);
      window.setTimeout(release, 120);
    };
    const move = (event: PointerEvent) => {
      const s = start.current;
      const el = panel.current;
      if (!s || !el || event.pointerId !== s.pointerId) return;
      const dy = event.clientY - s.y;
      const dx = event.clientX - s.x;
      // A mostly-horizontal drag starting in a horizontal scroller belongs to it.
      if (!s.moved && s.inHScroll && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
        start.current = null;
        return;
      }
      if (!s.moved && Math.abs(dy) < SWIPE && Math.abs(dx) < SWIPE) return;
      if (!s.moved) {
        if (Math.abs(dx) > Math.abs(dy) * 1.5) {
          start.current = null;
          return;
        }
        if (big && s.fromContent) {
          // Big, from the content: up scrolls the content; down only pulls the
          // sheet when the content is already at the top.
          if (dy < 0) {
            start.current = null;
            return;
          }
          const scroller = contentScroller(el);
          if (scroller.scrollTop > 0) {
            start.current = null;
            return;
          }
        }
        s.moved = true;
        claim(s, el);
      }
      // Velocity from the events' own timestamps, not the wall clock: a busy
      // main thread can deliver moves late, which would read as a slow drag.
      // The interval is clamped so two moves sharing a timestamp can't explode it.
      const now = event.timeStamp;
      const dt = Math.max(8, now - s.lastT);
      s.velocity = 0.7 * s.velocity + (0.3 * (event.clientY - s.lastY)) / dt;
      s.lastY = event.clientY;
      s.lastT = now;
      const maxTop = Math.max(TOP_MIN, window.innerHeight - VISIBLE_MIN);
      const top = Math.min(maxTop, Math.max(TOP_MIN, s.top + dy));
      el.style.top = `${top}px`;
    };
    const up = (event: PointerEvent) => {
      const s = start.current;
      const el = panel.current;
      if (!s || event.pointerId !== s.pointerId) return;
      start.current = null;
      if (!s || !el) return;
      if (!s.moved) {
        if (s.onHandle) resize(!big);
        return;
      }
      suppressClick();
      const dy = event.clientY - s.y;
      // The release velocity: the smoothed last-interval speed, or the whole
      // drag's average when that is faster (a fast flick whose moves arrived
      // bunched reads slow interval by interval). A finger that stopped before
      // release flings nothing, whatever the average says.
      const now = event.timeStamp;
      let velocity = now - s.lastT > 80 ? 0 : s.velocity;
      if (velocity !== 0) {
        const overall = dy / Math.max(1, now - s.startT);
        if (Math.sign(overall) === Math.sign(velocity) && Math.abs(overall) > Math.abs(velocity)) velocity = overall;
      }
      const next = snapSheet({ dy, velocity, height: s.height, big });
      if (next === big) {
        restore(s, el);
        return;
      }
      // Snap: the layout effect animates from the dragged place (recorded here,
      // while the drag's inline styles are still on) to the new state's place.
      before.current = { height: el.offsetHeight, top: el.offsetTop };
      setBig(next);
    };
    const cancel = (event: PointerEvent) => {
      const s = start.current;
      const el = panel.current;
      if (!s || event.pointerId !== s.pointerId) return;
      start.current = null;
      if (!s || !el) return;
      if (s.moved) restore(s, el);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && big) resize(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    document.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      document.removeEventListener('keydown', key);
    };
  }, [big, resize, panel, setBig]);

  const onPointerDown = (event: ReactPointerEvent) => {
    const el = panel.current;
    if (!el) return;
    // A second finger mid-drag is not a new drag: it must not overwrite the
    // start the first finger is dragging from.
    if (start.current) return;
    const target = event.target as HTMLElement;
    const onHandle = Boolean(target.closest(handle));
    // Fields keep their own gestures: a drag out of a text field is selection, not a sheet move.
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    const anywhere = sheetDragAnywhere();
    if (!anywhere) {
      if (!onHandle && !target.closest(head)) return;
      // Buttons and fields inside the heading keep their own taps.
      if (!onHandle && target.closest('button, input, textarea, a, label')) return;
    }
    start.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      onHandle,
      fromContent: !onHandle && !target.closest(head),
      top: el.offsetTop,
      height: el.offsetHeight,
      lastY: event.clientY,
      lastT: event.timeStamp,
      startT: event.timeStamp,
      velocity: 0,
      inHScroll: Boolean(target.closest('.strip, .builds')),
    };
  };

  return { onPointerDown, resize };
}
