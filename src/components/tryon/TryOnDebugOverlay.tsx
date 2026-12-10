import { useEffect, useRef, type RefObject } from 'react';
import { coverMap, INNER_LIP_CONTOUR, LM } from '../../lib/tryon/fit';
import type { LatestResult } from './useFaceTracker';

/**
 * Debug-only landmark overlay (FIX_PLAN §0): a 2D canvas over the video
 * drawing mouth corners 61 / 291, upper-lip centre 13, lower-lip centre 14,
 * and the inner-lip contour. This is the check SPIKE_PLAN §5.3 required and
 * REVIEW.md note 3 recorded as undocumented: if the contour does not hug
 * the lips, the landmark set is wrong and no fit constant will save it.
 *
 * Off by default — on only behind `?debug` or the open Test readout —
 * never in the normal view. It draws from the same resultRef the 3D canvas
 * reads, so the overlay and the grillz can never disagree about the face.
 */
export function TryOnDebugOverlay({
  videoRef,
  resultRef,
  active,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  resultRef: RefObject<LatestResult | null>;
  active: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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
  }, [active, resultRef, videoRef]);

  if (!active) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
    />
  );
}
