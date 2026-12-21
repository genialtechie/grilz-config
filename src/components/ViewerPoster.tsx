import type { CSSProperties } from 'react';
import { HOLDER_PLACEHOLDER, posterRect } from '../lib/poster';
import type { Frame } from '../lib/types';

/**
 * The still shown where the 3D model will be drawn (it fades once the model is on screen). With a frame
 * (the creator) it lies in the band the model will be framed in, so the live piece fades in right
 * under it; without one it fills the canvas, where the model first draws (the old builder).
 * `placeholder` (with no frame yet) uses the shell's approximate placement, HOLDER_PLACEHOLDER.
 * Kept free of three.js: the creator shows it while the 3D code is still downloading.
 */
export function ViewerPoster({ src, frame, done = false, placeholder = false }: { src: string; frame?: Frame | null; done?: boolean; placeholder?: boolean }) {
  const style: CSSProperties | undefined = frame ? { inset: 'auto', ...posterRect(frame) } : placeholder ? { inset: 'auto', ...HOLDER_PLACEHOLDER } : undefined;
  return <img className={done ? 'viewer-poster viewer-poster--done' : 'viewer-poster'} src={src} alt="" decoding="sync" aria-hidden="true" style={style} />;
}
