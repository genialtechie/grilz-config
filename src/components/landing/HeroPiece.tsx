import { Component, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import Scene from '../three/Scene';
import { baseToothState } from '../../lib/hooks/useGrillzCustomization';
import { toothCustomization } from '../../lib/toothCustomization';
import type { DesignSnapshot } from '../../lib/savedDesign';
import type { ToothCustomization } from '../../lib/types';
import type { Frame } from '../../lib/types';

// The live piece behind the hero: the builder's own scene, on a transparent
// canvas so the page's background shows through. Loaded on its own after the
// page has painted (see LandingPage), so the words never wait for three.js.

/** If WebGL can't start, the hero simply has no piece; the page carries on. */
class Quiet extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const noop = () => {};

type HeroFraming = { frame: Frame; anchor: 'center' | 'bottom' };

/**
 * The clear band the piece may sit in, measured from the page instead of guessed:
 * the top bar is absolutely positioned over the hero, so the band starts below it,
 * and the home block (caption, headline, buttons) sits below the canvas, so the
 * band ends where it starts. Left/right are the visible part of the canvas — the
 * piece is centred in what the customer can actually see. The piece is centred
 * in the band on every screen (Haleem: "come down / center in the hero band") —
 * bottom-anchoring left ~240px of empty canvas above the model on a phone.
 */
function measureHeroFraming(): HeroFraming | null {
  if (typeof window === 'undefined') return null;
  const canvas = document.querySelector('.vl-piece .viewer-canvas');
  if (!canvas) return null;
  const c = canvas.getBoundingClientRect();
  if (c.height < 10 || c.width < 10) return null;
  const bar = document.querySelector('.vl-bar')?.getBoundingClientRect();
  const home = document.querySelector('.vl-home')?.getBoundingClientRect();
  const top = bar ? Math.max(0, Math.min(c.height, bar.bottom - c.top)) : 0;
  const bottom = home ? Math.max(Math.min(c.height, home.top - c.top), top + 40) : c.height;
  const left = Math.max(0, -c.left);
  const right = Math.min(c.width, window.innerWidth - c.left);
  return { frame: { top, bottom, left, right }, anchor: 'center' };
}

/** The demo card on /jewelers: the piece has a box of its own, so it fills that box. */
function measureBox(): HeroFraming | null {
  const box = document.querySelector('.vl-demo-3d .viewer-canvas')?.getBoundingClientRect();
  if (!box || box.height < 10 || box.width < 10) return null;
  return { frame: { top: box.height * 0.03, bottom: box.height * 0.97, left: 0, right: box.width }, anchor: 'center' };
}

export default function HeroPiece({ design, onReady, inBox = false }: { design: Pick<DesignSnapshot, 'teeth' | 'base' | 'overrides' | 'set'>; onReady: () => void; inBox?: boolean }) {
  const measureFraming = inBox ? measureBox : measureHeroFraming;
  const customizations = useMemo<ToothCustomization[]>(() => {
    const on = new Set(design.teeth);
    return Array.from({ length: 32 }, (_, index) =>
      on.has(index) ? toothCustomization(design.overrides[index] ?? design.base, design.set, index) : { ...baseToothState },
    );
  }, [design]);
  const [framing, setFraming] = useState<HeroFraming | null>(null);
  // What the piece shows, as a string the scene can watch: when the showcase
  // turns to the next build the scene must draw a frame for it (see Scene —
  // with frameloop="demand" nothing draws unless something asks for a frame).
  const designKey = useMemo(
    () => JSON.stringify({ teeth: design.teeth, base: design.base, overrides: design.overrides, set: design.set }),
    [design],
  );

  // Measure before the first frame the piece draws, then keep up with resizes
  // (a phone's toolbar showing or hiding moves the band).
  useLayoutEffect(() => {
    setFraming(measureFraming());
  }, [measureFraming]);
  useEffect(() => {
    if (!('ResizeObserver' in window)) return;
    const measure = () => setFraming(measureFraming());
    // The band's edges move when the home block grows or shrinks (a longer
    // caption, a wrapped headline) or the top bar changes height, not only
    // when the hero itself resizes — so watch all three, and re-measure once
    // the webfonts land (they move the home block's height).
    const ro = new ResizeObserver(measure);
    for (const selector of ['.vl-hero', '.vl-home', '.vl-bar', '.vl-demo-3d']) {
      const el = document.querySelector(selector);
      if (el) ro.observe(el);
    }
    window.addEventListener('resize', measure);
    if (document.fonts) document.fonts.ready.then(measure).catch(() => {});
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measureFraming]);

  return (
    <Quiet>
      <Scene
        customizations={customizations}
        selectedTeeth={[]}
        isSelectionMode={false}
        toggleToothSelection={noop}
        onReady={onReady}
        frame={framing?.frame ?? null}
        // No opening swing on the landing: the framing is the same whenever anyone
        // looks at it, on every build, instead of a moving target for 7 seconds.
        swingSeconds={0}
        homeAnchor={framing?.anchor ?? 'center'}
        designKey={designKey}
        warm={false}
      />
    </Quiet>
  );
}
