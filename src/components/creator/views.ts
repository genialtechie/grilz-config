// The stage's fixed views (MAG-211): what Turn steps through on phones and
// computers. Kept free of React so the cycle can be tested on its own.
import type { ViewRequest } from '../../lib/types';

export type ViewSide = ViewRequest['side'];

/**
 * Turn's next step: front → right → left → front. `at` is the step the tap
 * leaves (0 = front, 1 = right, -1 = left), carried between taps.
 */
export function nextTurn(at: number): { at: number; side: ViewSide } {
  const next = ((at + 2) % 3) - 1;
  return { at: next, side: next > 0 ? 'right' : next < 0 ? 'left' : 'front' };
}
