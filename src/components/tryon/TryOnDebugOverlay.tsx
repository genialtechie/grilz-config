import { useEffect, useRef, type RefObject } from 'react';
import { coverMap, INNER_LIP_CONTOUR, LM } from '../../lib/tryon/fit';
import { maskToRgba, TEETH_MODEL } from '../../lib/tryon/teethFit';
import type { TeethMaskResult } from '../../lib/tryon/teethSegmenter';
import type { LatestResult } from './useFaceTracker';

/**
 * Debug-only landmark overlay (FIX_PLAN §0): a 2D canvas over the video
 * drawing mouth corners 61 / 291, upper-lip centre 13, lower-lip centre 14,
 * and the inner-lip contour. This is the check SPIKE_PLAN §5.3 required and
 * REVIEW.md note 3 recorded as undocumented: if the contour does not hug
 * the lips, the landmark set is wrong and no fit constant will save it.
 *
 * It also draws the teeth mask (green) + lips mask (magenta) from the
 * segmenter when one exists — the check that the model sees teeth where
 * the teeth are. The mask is in model coords (full frame squashed to
 * 224x224), so it is drawn into the full-frame stage rect, which the
 * cover crop then clips exactly like the video.
 *
 * Off by default — on only behind `?debug` or the open Test readout —
 * never in the normal view. It draws from the same resultRef the 3D canvas
 * reads, so the overlay and the grillz can never disagree about the face.
 */
export function TryOnDebugOverlay({
  videoRef,
  resultRef,
  maskRef,
  active,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  resultRef: RefObject<LatestResult | null>;
  /** Latest teeth mask (written by the segmenter run loop). */
  maskRef: RefObject<TeethMaskResult | null>;
  active: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastMaskAtMsRef = useRef(0);

  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const canvas = canvasRef.current;
      const video = videoRef.current;
      if (!canvas || !video) return;
      const dpr = window.devicePixelRatio || 1;
      const cssWidth = canvas.clientWidth;
      const cssHeight = canvas.clientHeight;
      if (!cssWidth || !cssHeight) return;
      if (canvas.width !== Math.round(cssWidth * dpr) || canvas.height !== Math.round(cssHeight * dpr)) {
        canvas.width = Math.round(cssWidth * dpr);
        canvas.height = Math.round(cssHeight * dpr);
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssWidth, cssHeight);
      const latest = resultRef.current;
      const landmarks = latest?.result.faceLandmarks?.[0];
      if (!latest || !landmarks) return;
      // Teeth + lips mask, when the segmenter has produced one. The mask
      // is the full frame squashed to 224x224, so it draws into the
      // full-frame stage rect (the cover crop clips it like the video).
      const mask = maskRef.current;
      if (mask && mask.atMs !== lastMaskAtMsRef.current) {
        lastMaskAtMsRef.current = mask.atMs;
        const maskCanvas = (maskCanvasRef.current ??= document.createElement('canvas'));
        maskCanvas.width = TEETH_MODEL.inputSize;
        maskCanvas.height = TEETH_MODEL.inputSize;
        const maskCtx = maskCanvas.getContext('2d');
        if (maskCtx) {
          const rgba = maskToRgba(mask.teeth, mask.lips, TEETH_MODEL.inputSize);
          maskCtx.putImageData(new ImageData(rgba, TEETH_MODEL.inputSize, TEETH_MODEL.inputSize), 0, 0);
        }
      }
      if (mask && maskCanvasRef.current) {
        const topLeft = coverMap(0, 0, latest.videoWidth, latest.videoHeight, cssWidth, cssHeight);
        const bottomRight = coverMap(latest.videoWidth, latest.videoHeight, latest.videoWidth, latest.videoHeight, cssWidth, cssHeight);
        ctx.drawImage(
          maskCanvasRef.current,
          topLeft.x,
          topLeft.y,
          bottomRight.x - topLeft.x,
          bottomRight.y - topLeft.y,
        );
      }
      // Video px → stage px, same cover mapping the 3D fit uses.
      const map = (index: number) => {
        const lm = landmarks[index];
        return coverMap(lm.x * latest.videoWidth, lm.y * latest.videoHeight, latest.videoWidth, latest.videoHeight, cssWidth, cssHeight);
      };
      // Inner-lip contour, closed loop.
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 2;
      ctx.beginPath();
      INNER_LIP_CONTOUR.forEach((index, i) => {
        const p = map(index);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.stroke();
      // Landmark dots: corners yellow, 13 cyan, 14 magenta.
      const dot = (index: number, color: string, label: string) => {
        const p = map(index);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillText(label, p.x + 7, p.y - 7);
      };
      dot(LM.mouthLeft, '#facc15', '61');
      dot(LM.mouthRight, '#facc15', '291');
      dot(LM.upperLip, '#22d3ee', '13');
      dot(LM.lowerLip, '#f472b6', '14');
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [active, resultRef, videoRef, maskRef]);

  if (!active) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
}
