import { Component, computed, inject, signal, viewChildren } from '@angular/core';
import { Router } from '@angular/router';
import { CaptureCardComponent } from '../capture-card.component';
import { GlassButtonComponent } from '../glass-button.component';
import { FocusOnInitDirective } from '../focus-on-init.directive';
import { ExportService } from '../export.service';
import { attributions, formatMomentTitle } from '../format';
import { Capture } from '../models';
import { layoutFor, rowsOf } from '../grid-layout';
import { MomentService } from '../moment.service';

interface Row {
  /** grid row this group of captures sits in */
  row: number;
  /** number of the first capture in this row (1-based) */
  start: number;
  items: { capture: Capture; index: number; col: number }[];
}

@Component({
  selector: 'app-moment',
  standalone: true,
  imports: [CaptureCardComponent, GlassButtonComponent, FocusOnInitDirective],
  template: `
    <main id="main" class="page">
      <h1 class="title" tabindex="-1" appFocusOnInit>{{ title() }}</h1>

      <div class="grid" [class.m1]="master() === 1" [class.m2]="master() === 2" [class.m3]="master() === 3">
        @for (row of rows(); track row.row) {
          <div class="row">
            @for (item of row.items; track item.capture.id) {
              <app-capture-card
                class="cell"
                [capture]="item.capture"
                [index]="item.index"
                [style.--row]="row.row"
                [style.--col]="item.col"
              />
            }
            <ol
              class="labels"
              [style.--row]="row.row"
              [attr.start]="row.start"
              [attr.aria-label]="'camera locations, captures ' + row.start + ' to ' + (row.start + row.items.length - 1)"
            >
              @for (item of row.items; track item.capture.id) {
                <li>{{ item.capture.label }}</li>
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

    /*
      Every moment fills the same footprint (924 x 738 in the design), however many captures it has.
      The grid is made of "fine" columns: a capture always spans two of them, so a row can sit
      half a cell off the grid (see grid-layout.ts for where each count places its captures).
    */
    .grid {
      margin-top: 28px;
      display: grid;
      gap: 16px;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    /* .row only groups a row's captures and its label list; it takes no part in the layout */
    .row { display: contents; }
    .m1 .cell { grid-column: 1 / -1; }
    .labels { display: none; }

    .credit { margin-top: 28px; font-size: 12px; color: var(--stone-deep); }

    .actions { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; margin-top: 40px; }

    @media (max-width: 440px) {
      .grid { grid-template-columns: minmax(0, 1fr); }
      .actions button { width: 100%; }
    }

    /* tablets and up: the patterned layout, captions stay under each capture */
    @media (min-width: 701px) {
      .grid { gap: 24px; }
      .grid.m3 { grid-template-columns: repeat(6, minmax(0, 134px)); --ar: 292 / 230; }
      .grid.m2 { grid-template-columns: repeat(4, minmax(0, 213px)); --ar: 450 / 357; }
      .grid.m1 { grid-template-columns: repeat(2, minmax(0, 450px)); --ar: 924 / 738; }
      .grid .cell { grid-row: var(--row); grid-column: var(--col) / span 2; }
    }

    /* wide screens: the numbered list sits beside each row, so captions under captures are hidden */
    @media (min-width: 1101px) {
      .grid.m3 { grid-template-columns: repeat(6, minmax(0, 134px)) minmax(180px, 1fr); }
      .grid.m2 { grid-template-columns: repeat(4, minmax(0, 213px)) minmax(180px, 1fr); }
      .grid.m1 { grid-template-columns: repeat(2, minmax(0, 450px)) minmax(180px, 1fr); }
      .labels {
        display: block;
        grid-row: var(--row);
        grid-column: -2 / -1;
        align-self: end;
        margin: 0;
        padding: 0 0 2px 1.6em;
        font-size: 18px;
        font-weight: 300;
        line-height: 22px;
        overflow-wrap: anywhere;
      }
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

  private layout = computed(() => layoutFor(this.moment().captures.length));
  master = computed(() => this.layout().master);

  rows = computed<Row[]>(() => {
    const layout = this.layout();
    const all = this.moment().captures;
    return rowsOf(layout).map((r) => ({
      row: r.row,
      start: r.start,
      items: all.slice(r.start - 1, r.start - 1 + r.count).map((capture, k) => ({
        capture,
        index: r.start + k,
        col: layout.slots[r.start - 1 + k].col,
      })),
    }));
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
