import { Component, Input } from '@angular/core';

/**
 * The frosted "glass" pill button used on every page.
 * Usage: <button appGlass tone="gold" type="submit">look at a moment at home</button>
 * (It stays a real <button>, so keyboard and screen readers behave natively.)
 */
@Component({
  selector: 'button[appGlass]',
  standalone: true,
  host: {
    '[class.gold]': "tone === 'gold'",
    '[class.stone]': "tone === 'stone'",
  },
  template: `<ng-content />`,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 14px 40px;
      font: 400 20px/1.2 var(--font);
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.6);
      background-color: rgba(235, 219, 180, 0.22);
      box-shadow: 0 6px 18px rgba(127, 116, 91, 0.16), inset 0 1px 0 rgba(255, 255, 255, 0.55);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      cursor: pointer;
      transition: background-color 0.25s ease, color 0.25s ease, box-shadow 0.25s ease, transform 0.15s ease;
    }
    :host(.gold) { color: var(--olive-deep); }
    :host(.stone) { color: var(--stone-deep); }

    :host(.gold:hover:not(:disabled)), :host(.gold:focus-visible) {
      background-color: var(--olive-hover);
      color: var(--gold);
    }
    :host(.stone:hover:not(:disabled)), :host(.stone:focus-visible) {
      background-color: var(--stone-deep);
      color: var(--pearl);
    }
    :host(:active:not(:disabled)) { transform: translateY(1px); }
    :host(:disabled) { opacity: 0.55; cursor: not-allowed; }

    @media (prefers-reduced-motion: reduce) {
      :host { transition: none; }
    }
  `,
})
export class GlassButtonComponent {
  @Input() tone: 'gold' | 'stone' = 'gold';
}
