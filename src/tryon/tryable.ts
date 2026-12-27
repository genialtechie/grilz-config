import type { RenderSpec } from '../lib/renderSpec';

// Free of three.js, so the panel can ask before the try-on is downloaded.

/** The top teeth the try-on covers: canine to canine. */
export const FRONT_SIX = [5, 6, 7, 8, 9, 10] as const;
const covered = (index: number) => (FRONT_SIX as readonly number[]).includes(index);

/** A design with at least one tooth the try-on can show. */
export const canTryOn = (spec: Pick<RenderSpec, 'teeth'>) => spec.teeth.some((tooth) => covered(tooth.index));
/** It also has teeth the try-on leaves out (the bottom row, further back). */
export const showsPart = (spec: Pick<RenderSpec, 'teeth'>) => canTryOn(spec) && spec.teeth.some((tooth) => !covered(tooth.index));

/** How a picture or video can leave the page. */
export type WayOut = 'sheet' | 'both' | 'save';
/** The phone's share sheet has Instagram, TikTok and the rest; on an iPhone it is also the way into the camera roll. */
export const wayOut = (canShareFile: boolean, iPhone: boolean): WayOut => (canShareFile ? (iPhone ? 'sheet' : 'both') : 'save');

/** What is written on the picture: the shop's handle, or its name. */
export const signature = (ownSite: boolean, shop: string, instagram: string | undefined) => {
  if (ownSite) return 'Designed on vvslab.io';
  const handle = instagram?.trim().replace(/^@/, '');
  return `Designed at ${handle ? `@${handle}` : shop}`;
};
