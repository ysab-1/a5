import { Injectable } from '@angular/core';
import { drawGradient } from './gradient-config';
import { attributions, formatMomentTitle } from './format';
import { Moment } from './models';

// Layout copied from the "captures saved" frame in Figma (1440 wide).
const W = 1440;
const X0 = 80;
const CELL_W = 292;
const CELL_H = 230;
const GAP = 24;
const TOP = 147;
const LABEL_X = 1036;
const BOTTOM = 139;
const SCALE = 2; // render at 2x so the PNG stays sharp

@Injectable({ providedIn: 'root' })
export class ExportService {
  /** Draws the moment (title, 3-wide grid, numbered labels, gradient) and downloads it as a PNG. */
  async savePng(moment: Moment, images: (HTMLImageElement | null)[]): Promise<void> {
    await Promise.all([
      document.fonts.load('400 20px "Averia Serif Libre"'),
      document.fonts.load('300 18px "Averia Serif Libre"'),
      document.fonts.load('300 12px "Averia Serif Libre"'),
    ]);

    const n = moment.captures.length;
    const rows = Math.ceil(n / 3);
    const H = TOP + rows * CELL_H + (rows - 1) * GAP + BOTTOM;

    const canvas = document.createElement('canvas');
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    ctx.scale(SCALE, SCALE);

    drawGradient(ctx, W, H, 'moment');

    ctx.fillStyle = '#2D2B27';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '400 20px "Averia Serif Libre", Georgia, serif';
    ctx.fillText(formatMomentTitle(moment), X0, 118);

    ctx.font = '300 18px "Averia Serif Libre", Georgia, serif';
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 3);
      const col = i % 3;
      const x = X0 + col * (CELL_W + GAP);
      const y = TOP + row * (CELL_H + GAP);

      ctx.fillStyle = 'rgba(95, 92, 85, 0.25)';
      ctx.fillRect(x, y, CELL_W, CELL_H);
      const img = images[i];
      if (img && img.naturalWidth > 0) this.drawCover(ctx, img, x, y, CELL_W, CELL_H);
    }

    // numbered labels sit to the right of each row, bottom-aligned with the row
    ctx.fillStyle = '#2D2B27';
    ctx.font = '300 18px "Averia Serif Libre", Georgia, serif';
    for (let row = 0; row < rows; row++) {
      const first = row * 3;
      const items = moment.captures.slice(first, first + 3);
      const rowBottom = TOP + row * (CELL_H + GAP) + CELL_H;
      items.forEach((c, k) => {
        const baseline = rowBottom - 9 - (items.length - 1 - k) * 22;
        ctx.fillText(`${first + k + 1}. ${c.label}`, LABEL_X, baseline, W - LABEL_X - 24);
      });
    }

    // the API asks us to keep each camera's attribution
    ctx.fillStyle = '#5f5c55';
    ctx.font = '300 12px "Averia Serif Libre", Georgia, serif';
    ctx.fillText(`cameras: ${attributions(moment).join(', ').toLowerCase()} · via livetrafficcam.com · see u at home`, X0, H - 40);

    await this.download(canvas, this.fileName(moment));
  }

  private drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number): void {
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const sw = w / scale;
    const sh = h / scale;
    const sx = (img.naturalWidth - sw) / 2;
    const sy = (img.naturalHeight - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
  }

  private fileName(moment: Moment): string {
    const slug = moment.label.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const d = moment.capturedAt;
    const pad = (v: number) => String(v).padStart(2, '0');
    return `see-u-at-home_${slug}_${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}.png`;
  }

  private download(canvas: HTMLCanvasElement, name: string): Promise<void> {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error('could not create PNG'));
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        resolve();
      }, 'image/png');
    });
  }
}
