import { Component, computed, input } from '@angular/core';
import { GRADIENTS, GradientVariant } from './gradient-config';

/** Full-screen animated gradient map. Switching `variant` glides the blobs to their new spots. */
@Component({
  selector: 'app-gradient-map',
  standalone: true,
  template: `
    <div class="map" aria-hidden="true">
      @for (b of blobs(); track $index) {
        <div
          class="blob"
          [style.left.%]="b.x * 100"
          [style.top.%]="b.y * 100"
          [style.width]="b.size * 200 + 'vmax'"
          [style.height]="b.size * 200 + 'vmax'"
          [style.opacity]="b.alpha"
        >
          <span
            class="inner"
            [style.background]="'radial-gradient(closest-side, ' + b.color + ', transparent)'"
            [style.animation-delay]="-($index * 4) + 's'"
          ></span>
        </div>
      }
    </div>
  `,
  styles: `
    .map {
      position: fixed;
      inset: 0;
      z-index: -1;
      overflow: hidden;
      pointer-events: none;
      background: #E1DCD0;
    }
    .blob {
      position: absolute;
      transform: translate(-50%, -50%);
      transition: left 1.8s ease, top 1.8s ease, width 1.8s ease, height 1.8s ease, opacity 1.8s ease;
    }
    .inner {
      display: block;
      width: 100%;
      height: 100%;
      animation: drift 26s ease-in-out infinite alternate;
    }
    @keyframes drift {
      from { transform: translate3d(-4%, -3%, 0) scale(1); }
      to   { transform: translate3d(4%, 3%, 0) scale(1.1); }
    }
    @media (prefers-reduced-motion: reduce) {
      .blob { transition: none; }
      .inner { animation: none; }
    }
  `,
})
export class GradientMapComponent {
  variant = input<GradientVariant>('home');
  blobs = computed(() => GRADIENTS[this.variant()]);
}
