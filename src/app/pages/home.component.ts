import { Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { GlassButtonComponent } from '../glass-button.component';
import { FocusOnInitDirective } from '../focus-on-init.directive';
import { MomentService } from '../moment.service';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [FormsModule, GlassButtonComponent, FocusOnInitDirective],
  template: `
    <main id="main" class="home">
      <h1 class="title" tabindex="-1" appFocusOnInit>missing home?</h1>
      <h2 class="heading">see your home roads at this exact moment.</h2>

      <form class="form" (ngSubmit)="submit()">
        <div class="fields">
          <div class="field dest">
            <label class="label" for="destination">find a city, specific highway, or street</label>
            <p class="hint" id="dest-hint">locations from 22 states in the united states are available.</p>
            <input
              id="destination"
              name="destination"
              type="text"
              autocomplete="off"
              placeholder="type your destination"
              [(ngModel)]="destination"
              (ngModelChange)="clearError()"
              [attr.aria-describedby]="destError() ? 'dest-hint dest-error' : 'dest-hint'"
              [attr.aria-invalid]="destError() ? 'true' : null"
            />
            @if (destError(); as message) {
              <p class="error" id="dest-error" role="alert">{{ message }}</p>
            }
          </div>

          <div class="field count">
            <label class="label" for="count">choose a number of captures to view (up to 9)</label>
            <p class="hint" id="count-hint">if you choose a specific highway or street, there may be a maximum amount of captures you can view.</p>
            <div class="count-row">
              <select
                id="count"
                name="count"
                [(ngModel)]="count"
                (ngModelChange)="clearError()"
                [class.empty]="count === null"
                [attr.aria-describedby]="countError() ? 'count-hint count-error' : 'count-hint'"
                [attr.aria-invalid]="countError() ? 'true' : null"
              >
                <option [ngValue]="null" disabled hidden>enter a # of captures</option>
                @for (n of options; track n) {
                  <option [ngValue]="n">{{ n }}</option>
                }
              </select>
              @if (countError(); as message) {
                <p class="error inline" id="count-error" role="alert">{{ message }}</p>
              }
            </div>
          </div>
        </div>

        <button appGlass tone="gold" type="submit" [disabled]="!canSubmit()">look at a moment at home</button>
      </form>

      <p class="about">
        <strong>see u at home</strong> was made to connect people back to the roads that remind them of another chapter of their story.<br />
        all screen captures are pulled from U.S. D.O.T. cameras nationwide.<br />
        make home not feel so far away.
      </p>
    </main>
  `,
  styles: `
    .home {
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 40px var(--gutter) 10vh;
    }
    .title { font-size: 30px; font-weight: 700; line-height: 1.2; }
    .heading { font-size: 26px; font-weight: 400; line-height: 1.25; margin-top: 4px; }

    .form { margin-top: 36px; }
    .fields { display: flex; flex-wrap: wrap; gap: 20px 33px; align-items: flex-start; }
    .field { min-width: 0; }
    .dest { width: min(415px, 100%); }
    .count { max-width: 100%; }

    .label { display: block; font-size: 18px; font-weight: 300; }
    .hint { font-size: 12px; font-weight: 300; line-height: 1.4; color: var(--stone-deep); margin: 2px 0 10px; max-width: 560px; }

    input, select {
      width: 100%;
      height: 44px;
      padding: 0 14px;
      font: 300 18px var(--font);
      color: var(--ink);
      background-color: rgba(142, 138, 127, 0.1);
      border: 1px solid rgba(255, 255, 255, 0.55);
      border-radius: 10px;
      box-shadow: inset 0 2px 5px rgba(45, 43, 39, 0.07), 0 1px 0 rgba(255, 255, 255, 0.45);
      transition: background-color 0.2s ease, box-shadow 0.2s ease;
    }
    input::placeholder { color: var(--stone-deep); opacity: 1; }
    input:hover, select:hover { background-color: rgba(142, 138, 127, 0.16); }
    input:focus-visible, select:focus-visible { outline: 3px solid var(--olive-hover); outline-offset: 2px; }
    [aria-invalid='true'] { border-color: var(--rose-deep); }

    .count-row { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
    select {
      width: 223px;
      appearance: none;
      -webkit-appearance: none;
      padding-right: 40px;
      cursor: pointer;
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='18' viewBox='0 0 12 18'%3E%3Cpath d='M2 7l4-4 4 4M2 11l4 4 4-4' fill='none' stroke='%235f5c55' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: right 14px center;
    }
    select.empty { color: var(--stone-deep); }

    .error { font-size: 13px; font-weight: 400; line-height: 1.4; color: var(--rose-text); margin-top: 8px; }
    .error.inline { margin-top: 0; max-width: 340px; }

    button[appGlass] { margin-top: 22px; }

    .about { margin-top: 44px; max-width: 840px; font-size: 16px; line-height: 1.5; color: var(--rose-text); }
    .about strong { font-weight: 700; }

    @media (max-width: 600px) {
      .title { font-size: 26px; }
      .heading { font-size: 21px; }
      select { width: 100%; }
      button[appGlass] { width: 100%; }
    }
  `,
})
export class HomeComponent {
  private svc = inject(MomentService);
  private router = inject(Router);

  options = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  // pre-filled when we come back from a failed lookup, so the person doesn't retype
  destination = this.svc.destination();
  count: number | null = this.svc.count();

  destError = computed(() => (this.svc.error()?.field === 'destination' ? this.svc.error()!.message : null));
  countError = computed(() => (this.svc.error()?.field === 'count' ? this.svc.error()!.message : null));

  canSubmit(): boolean {
    return this.destination.trim().length > 0 && this.count !== null;
  }

  clearError(): void {
    if (this.svc.error()) this.svc.error.set(null);
  }

  submit(): void {
    if (!this.canSubmit() || this.count === null) return;
    this.svc.request(this.destination, this.count);
    this.router.navigateByUrl('/loading');
  }
}
