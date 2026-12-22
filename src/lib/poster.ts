import type { SetOptions, ToothDesign } from './renderSpec.js';

// The poster: a still of the set, shown in the 3D view's place while the 3D
// code and the model download, so the builder opens on the grillz instead of a
// spinner. The live model fades in over it.
//
// The two line up without any measuring. The viewer frames the model to fill a
// fixed share of the canvas along whichever axis runs out first (fitDistance),
// and the camera looks at the model's centre. A still taken on a canvas with
// the model's own aspect ratio fills that share along both axes at once, so
// showing it centred with `object-fit: contain` puts it at the size and place
// the live model will take, on any screen.

/**
 * Width over height of the poster images (scripts/posters/capture.ts): the
 * model's own, MODEL_SIZE in framing.ts. Written out here so this file, which
 * loads with the page, doesn't pull in three.js; a test keeps the two equal.
 */
export const POSTER_ASPECT = 4.84 / 2.41;

/**
 * The poster for a builder that opens on this design, or null when there is no
 * still of it. Stills exist for the default set in each metal: plain, solid,
 * deep cut, no fangs (which is what every shop that sells plain grillz opens on).
 */
export function posterFor(tooth: ToothDesign, set: Pick<SetOptions, 'fangs' | 'cut'>): string | null {
  if (tooth.type !== 'plain' || tooth.style !== 'solid' || set.fangs || set.cut !== 'deep') return null;
  return `/assets/posters/set-${tooth.metal}.webp`;
}

/**
 * The creator's opening still: the empty clear holder, which is what a new visitor's piece is before
 * any tooth is picked, at the model's own aspect (POSTER_ASPECT) on a transparent ground.
 */
export const HOLDER_POSTER = '/assets/posters/holder.webp';

/** How much of its own box along the limiting axis the piece fills in a still (framing.ts's VIEW_FRACTION; a test keeps them equal). */
export const POSTER_FILL = 0.82;
/** The share of the free band the live piece fills in the creator (Scene's framing). */
export const BAND_FILL = 0.84;

/** A band of the canvas the piece is framed in, in canvas px (types.ts Frame, kept free of imports here). */
type Band = { top: number; bottom: number; left: number; right: number };

/**
 * Where a still lies so that it sits exactly under the live model once that is framed in `band`:
 * centred in the band, scaled so the piece in it fills the share the live piece will (the box is
 * the band, `object-fit: contain` inside it keeps the aspect).
 */
export function posterRect(band: Band) {
  const k = BAND_FILL / POSTER_FILL;
  const width = (band.right - band.left) * k;
  const height = (band.bottom - band.top) * k;
  return { left: (band.left + band.right) / 2 - width / 2, top: (band.top + band.bottom) / 2 - height / 2, width, height };
}

/**
 * Where the holder lies before the creator knows its band (the loading shell, then the creator's fallback
 * until its layout is measured). An approximation of the door-mode band on a phone, which CSS alone can't
 * match exactly (the band's bottom is the start panel's top, measured later): as wide as the band's still
 * (about 1.02x the screen), starting under the header at 60px, about half the screen tall. Both use this so
 * shell -> fallback -> exact band has at most one small move.
 */
export const HOLDER_PLACEHOLDER = {
  position: 'absolute' as const,
  left: '50%',
  transform: 'translateX(-50%)',
  top: 60,
  width: 'min(102.4vw, 1100px)',
  height: 'min(52svh, 560px)',
  objectFit: 'contain' as const,
};
