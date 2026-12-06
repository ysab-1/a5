import { Component, computed, inject, signal, viewChildren } from '@angular/core';
import { Router } from '@angular/router';
import { CaptureCardComponent } from '../capture-card.component';
import { GlassButtonComponent } from '../glass-button.component';
import { FocusOnInitDirective } from '../focus-on-init.directive';
import { ExportService } from '../export.service';
import { attributions, formatMomentTitle } from '../format';
import { Capture } from '../models';
import { MomentService } from '../moment.service';

interface Row {
  /** number of the first capture in this row (1-based) */
  start: number;
  items: Capture[];
}

@Component({
  selector: 'app-moment',
  standalone: true,
  imports: [CaptureCardComponent, GlassButtonComponent, FocusOnInitDirective],
  template: `
    <main id="main" class="page">
      <h1 class="title" tabindex="-1" appFocusOnInit>{{ title() }}</h1>

      <div class="grid">
        @for (row of rows(); track row.start) {
          <div class="row">
            @for (c of row.items; track c.id; let i = $index) {
              <app-capture-card [capture]="c" [index]="row.start + i" />
            }
            <ol class="labels" [attr.start]="row.start" [attr.aria-label]="'camera locations, captures ' + row.start + ' to ' + (row.start + row.items.length - 1)">
              @for (c of row.items; track c.id) {
                <li>{{ c.label }}</li>
              }
            </ol>
          </div>
        }
      </div>

      <p class="credit">camera feeds via livetrafficcam.com · {{ credit() }}</p>

      <div class="actions">
        <button appGlass tone="stone" type="button" (click)="save()" [disabled]="saving()">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M10 2v10m0 0l-4-4m4 4l4-4M3 14v3h14v-3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          {{ saving() ? 'saving…' : 'save this moment' }}
        </button>
        <button appGlass tone="gold" type="button" (click)="another()">look at another moment</button>
      </div>

      <p class="sr-only" role="status" aria-live="polite">{{ status() }}</p>
    </main>
  `,
  styles: `
    .page { min-height: 100vh; padding: 56px var(--gutter) 40px; max-width: 1440px; margin: 0 auto; }
    .title { font-size: 20px; font-weight: 400; line-height: 1.3; }

    .grid { margin-top: 28px; display: flex; flex-direction: column; gap: 24px; }
    .row {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 292px)) minmax(0, 1fr);
      gap: 24px;
      align-items: end;
    }
    .labels {
      margin: 0;
      padding: 0 0 2px 1.6em;
      font-size: 18px;
      font-weight: 300;
      line-height: 22px;
      overflow-wrap: anywhere;
    }

    .credit { margin-top: 28px; font-size: 12px; color: var(--stone-deep); }

    .actions { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; margin-top: 40px; }

    /* below this width the label list is hidden and each capture shows its own caption */
    @media (max-width: 1100px) {
      .row { grid-template-columns: repeat(3, minmax(0, 1fr)); align-items: start; }
      .labels { display: none; }
    }
    @media (max-width: 700px) {
      .row { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
      .grid { gap: 16px; }
    }
    @media (max-width: 440px) {
      .row { grid-template-columns: minmax(0, 1fr); }
      .actions button { width: 100%; }
    }
  `,
})
export class MomentComponent {
  private svc = inject(MomentService);
  private router = inject(Router);
  private exporter = inject(ExportService);

  private cards = viewChildren(CaptureCardComponent);

  moment = computed(() => this.svc.moment()!);
  title = computed(() => formatMomentTitle(this.moment()));
  credit = computed(() => attributions(this.moment()).join(', '));

  rows = computed<Row[]>(() => {
    const all = this.moment().captures;
    const rows: Row[] = [];
    for (let i = 0; i < all.length; i += 3) rows.push({ start: i + 1, items: all.slice(i, i + 3) });
    return rows;
  });

  saving = signal(false);
  status = signal('');

  async save(): Promise<void> {
    this.saving.set(true);
    this.status.set('');
    try {
      await this.exporter.savePng(this.moment(), this.cards().map((c) => c.loadedImage()));
      this.status.set('your moment was saved as a png.');
    } catch {
      this.status.set('sorry, your moment could not be saved. please try again.');
    } finally {
      this.saving.set(false);
    }
  }

  another(): void {
    // reset only after leaving this page, so the template never renders without a moment
    this.router.navigateByUrl('/').then(() => this.svc.reset());
  }
}
