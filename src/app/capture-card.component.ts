import { Component, ElementRef, computed, input, signal, viewChild } from '@angular/core';
import { Capture } from './models';

/** One traffic-camera capture. Re-used for every cell in the grid. */
@Component({
  selector: 'app-capture-card',
  standalone: true,
  template: `
    <figure class="card">
      <div class="frame" [class.broken]="failed()">
        <img
          #img
          [src]="capture().imageUrl"
          [alt]="altText()"
          (error)="failed.set(true)"
        />
        @if (failed()) {
          <span class="fallback">this camera isn't sending a picture right now.</span>
        }
      </div>
      <figcaption class="cap"><span class="num">{{ index() }}.</span> {{ capture().label }}</figcaption>
    </figure>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .card { margin: 0; }
    .frame {
      position: relative;
      /* the grid sets --ar so every layout fills the same footprint; 292 / 230 is the 3 x 3 default */
      aspect-ratio: var(--ar, 292 / 230);
      overflow: hidden;
      background: rgba(95, 92, 85, 0.25);
      border-radius: 2px;
      box-shadow: 0 8px 22px rgba(45, 43, 39, 0.14);
    }
    img { display: block; width: 100%; height: 100%; object-fit: cover; }
    .broken img { display: none; }
    .fallback {
      position: absolute; inset: 0;
      display: flex; align-items: center; justify-content: center;
      padding: 16px; text-align: center;
      font-size: 14px; color: var(--stone-deep);
    }
    /* On narrow screens the numbered list beside the grid is hidden, so each capture carries its own caption. */
    .cap { display: none; margin-top: 8px; font-size: 16px; line-height: 1.25; color: var(--ink); }
    @media (max-width: 1100px) { .cap { display: block; } }
  `,
})
export class CaptureCardComponent {
  capture = input.required<Capture>();
  /** 1-based number shown with the capture */
  index = input.required<number>();

  failed = signal(false);
  private img = viewChild<ElementRef<HTMLImageElement>>('img');

  altText = computed(() => {
    const c = this.capture();
    const who = c.attribution ? ` ${c.attribution}.` : '';
    return `Capture ${this.index()}: live traffic camera at ${c.name}.${who}`;
  });

  /** The loaded <img> (used to paint the saved PNG), or null if it never loaded. */
  loadedImage(): HTMLImageElement | null {
    const el = this.img()?.nativeElement;
    return el && el.complete && el.naturalWidth > 0 ? el : null;
  }
}
