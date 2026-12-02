import { describe, expect, it } from 'vitest';
import { nextTurn } from '../views';

// Turn steps through the stage's fixed views (MAG-211): front, right, left,
// and back to front. The cycle is pure, so it is tested here; the Scene
// turns the camera to the side Turn asks for.
describe('Turn', () => {
  it('cycles front → right → left → front', () => {
    let at = 0;
    const sides = [];
    for (let i = 0; i < 6; i++) {
      const turned = nextTurn(at);
      at = turned.at;
      sides.push(turned.side);
    }
    expect(sides).toEqual(['right', 'left', 'front', 'right', 'left', 'front']);
  });
  it('three taps return to the front', () => {
    let at = 0;
    for (let i = 0; i < 3; i++) at = nextTurn(at).at;
    expect(at).toBe(0);
    expect(nextTurn(at).side).toBe('right');
  });
});
