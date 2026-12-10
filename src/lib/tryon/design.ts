import { DEFAULT_SET, DEFAULT_TOOTH, type RenderSpec } from '../renderSpec';

/**
 * THE single try-on design (SPIKE_PLAN §3). One constant, one design.
 * Changing the design = editing this constant (and re-verifying the price).
 * There is no UI that changes it.
 *
 * Values are the repo's own builder defaults until Haleem picks otherwise
 * (open decision D1): `yellow` / `10k` / `plain` / `solid` is DEFAULT_TOOTH,
 * and the centred 6+6 set is the builder's own default (`centeredSet(6)`).
 * Tooth indices follow the builder's numbering: top row 0–15, bottom 16–31,
 * centred 6 per row = 5–10 top, 21–26 bottom.
 */
export const TRYON_TEETH = [5, 6, 7, 8, 9, 10, 21, 22, 23, 24, 25, 26] as const;

export const TRYON_DESIGN: RenderSpec = {
  ...DEFAULT_SET,
  teeth: TRYON_TEETH.map((index) => ({ ...DEFAULT_TOOTH, index })),
};

/** Plain-words name for the one design, shown next to its one price line. */
export const TRYON_DESIGN_LABEL = '6 top + 6 bottom · Yellow gold 10K · Plain';
