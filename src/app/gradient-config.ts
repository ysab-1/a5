/**
 * The "gradient map" background. Each screen has its own arrangement of soft color blobs
 * (same six blobs every time, so the page can glide from one arrangement to the next).
 * This one config feeds both the on-screen background and the exported PNG.
 */
export type GradientVariant = 'home' | 'loading' | 'moment';

export interface GradientBlob {
  /** center, 0-1 across the width / height */
  x: number;
  y: number;
  /** radius as a fraction of the larger screen dimension */
  size: number;
  color: string;
  alpha: number;
}

export const BASE_COLOR = '#E1DCD0';

const ROSE = '#DCBABB';
const SAND = '#DCD3C0';
const PEARL = '#E1DCD0';
const GOLD = '#EBDBB4';

export const GRADIENTS: Record<GradientVariant, GradientBlob[]> = {
  // pink glows in the top-left and bottom-right corners
  home: [
    { x: 0, y: 0, size: 0.32, color: ROSE, alpha: 0.95 },
    { x: 1, y: 1, size: 0.3, color: ROSE, alpha: 0.95 },
    { x: 0.86, y: 0.28, size: 0.3, color: SAND, alpha: 0.95 },
    { x: 0.22, y: 0.78, size: 0.3, color: SAND, alpha: 0.9 },
    { x: 0.42, y: 0.12, size: 0.28, color: PEARL, alpha: 0.95 },
    { x: 0.7, y: 0.72, size: 0.28, color: PEARL, alpha: 0.9 },
  ],
  // the bottom-right pink fades out; only a small pink glow stays top-left
  loading: [
    { x: 0.02, y: 0.04, size: 0.2, color: ROSE, alpha: 0.9 },
    { x: 1, y: 1, size: 0.2, color: ROSE, alpha: 0 },
    { x: 0.84, y: 0.3, size: 0.32, color: SAND, alpha: 0.95 },
    { x: 0.2, y: 0.72, size: 0.32, color: SAND, alpha: 0.95 },
    { x: 0.5, y: 0.1, size: 0.3, color: PEARL, alpha: 0.95 },
    { x: 0.78, y: 0.82, size: 0.3, color: PEARL, alpha: 0.95 },
  ],
  // calmest: almost no pink, so the photos are the focus (also what the saved PNG uses)
  moment: [
    { x: 0, y: 0, size: 0.2, color: ROSE, alpha: 0.18 },
    { x: 1, y: 1, size: 0.2, color: ROSE, alpha: 0.12 },
    { x: 0.9, y: 0.12, size: 0.3, color: SAND, alpha: 0.8 },
    { x: 0.1, y: 0.88, size: 0.3, color: SAND, alpha: 0.8 },
    { x: 0.5, y: 0.5, size: 0.35, color: PEARL, alpha: 0.9 },
    { x: 0.78, y: 0.9, size: 0.28, color: GOLD, alpha: 0.25 },
  ],
};

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Paint a variant onto a canvas (used when saving a moment as a PNG). */
export function drawGradient(ctx: CanvasRenderingContext2D, w: number, h: number, variant: GradientVariant): void {
  ctx.fillStyle = BASE_COLOR;
  ctx.fillRect(0, 0, w, h);
  const big = Math.max(w, h);
  for (const b of GRADIENTS[variant]) {
    if (b.alpha <= 0) continue;
    const cx = b.x * w;
    const cy = b.y * h;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, b.size * big);
    g.addColorStop(0, rgba(b.color, b.alpha));
    g.addColorStop(1, rgba(b.color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}
