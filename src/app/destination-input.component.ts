import { Component, computed, inject, input, model, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, debounceTime, of, switchMap } from 'rxjs';
import { Suggestion, SuggestService } from './suggest.service';

let nextId = 0;

/**
 * Search box with suggestions as you type (cities, states, highways, camera locations).
 * Follows the ARIA "combobox with listbox popup" pattern: arrow keys move through the list,
 * Enter picks the highlighted item (or submits the form if none is highlighted), Escape closes it.
 *
 * Usage: <app-destination-input inputId="destination" [(value)]="destination" />
 */
@Component({
  selector: 'app-destination-input',
  standalone: true,
  template: `
    <div class="wrap">
      <input
        [id]="inputId()"
        type="text"
        role="combobox"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        placeholder="type your destination"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="open() ? listId : null"
        [attr.aria-activedescendant]="activeId()"
        [attr.aria-describedby]="describedBy() || null"
        [attr.aria-invalid]="invalid() ? 'true' : null"
        [value]="value()"
        (input)="onInput($any($event.target).value)"
        (keydown)="onKey($event)"
        (focus)="onFocus()"
        (blur)="onBlur()"
      />

      @if (open()) {
        <ul class="list" role="listbox" [id]="listId" aria-label="suggested destinations">
          @for (s of items(); track s.kind + s.query; let i = $index) {
            <li
              role="option"
              [id]="listId + '-' + i"
              [class.active]="i === active()"
              [attr.aria-selected]="i === active()"
              (mousedown)="$event.preventDefault()"
              (click)="choose(s)"
              (mouseenter)="active.set(i)"
            >
              <span class="name">{{ s.label }}</span>
              <span class="meta">{{ s.kind }}{{ s.region ? ' · ' + s.region : '' }}</span>
            </li>
          }
        </ul>
      }

      <span class="sr-only" role="status" aria-live="polite">{{ announcement() }}</span>
    </div>
  `,
  styles: `
    :host { display: block; }
    .wrap { position: relative; }

    input {
      width: 100%;
      height: 44px;
      padding: 0 14px;
      font: 300 18px var(--font);
      color: var(--ink);
      background-color: rgba(142, 138, 127, 0.1);
      border: 1px solid rgba(255, 255, 255, 0.55);
      border-radius: 10px;
      box-shadow: inset 0 2px 5px rgba(45, 43, 39, 0.07), 0 1px 0 rgba(255, 255, 255, 0.45);
      transition: background-color 0.2s ease;
    }
    input::placeholder { color: var(--stone-deep); opacity: 1; }
    input:hover { background-color: rgba(142, 138, 127, 0.16); }
    input:focus-visible { outline: 3px solid var(--olive-hover); outline-offset: 2px; }
    input[aria-invalid='true'] { border-color: var(--rose-deep); }

    .list {
      position: absolute;
      z-index: 20;
      top: calc(100% + 6px);
      left: 0;
      min-width: 100%;
      width: max-content;
      max-width: min(560px, calc(100vw - 2 * var(--gutter)));
      margin: 0;
      padding: 6px;
      max-height: min(60vh, 440px);
      overflow-y: auto;
      list-style: none;
      border-radius: 14px;
      background-color: rgba(225, 220, 208, 0.94);
      border: 1px solid rgba(255, 255, 255, 0.65);
      box-shadow: 0 14px 34px rgba(45, 43, 39, 0.2);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
    }
    li {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 18px;
      padding: 10px 12px;
      border-radius: 9px;
      font-size: 18px;
      cursor: pointer;
    }
    li.active { background-color: rgba(127, 116, 91, 0.2); }
    .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .meta { flex: none; font-size: 13px; color: var(--stone-deep); white-space: nowrap; }
  `,
})
export class DestinationInputComponent {
  private api = inject(SuggestService);

  inputId = input('destination');
  describedBy = input('');
  invalid = input(false);
  /** the text in the box; supports [(value)] */
  value = model('');

  readonly listId = `dest-list-${nextId++}`;
  items = signal<Suggestion[]>([]);
  active = signal(-1);
  open = signal(false);
  private focused = false;

  activeId = computed(() => (this.open() && this.active() >= 0 ? `${this.listId}-${this.active()}` : null));
  announcement = computed(() => {
    const n = this.items().length;
    return this.open() && n ? `${n} suggestion${n === 1 ? '' : 's'} available. use the up and down arrow keys to review them.` : '';
  });

  private typed = new Subject<string>();

  constructor() {
    this.typed
      .pipe(
        debounceTime(200),
        // switchMap drops the answer to an older keystroke if a newer one has been sent
        switchMap((q) => (q.length < 2 ? of([] as Suggestion[]) : this.api.suggest(q))),
        takeUntilDestroyed(),
      )
      .subscribe((list) => {
        this.items.set(list);
        this.active.set(-1);
        this.open.set(this.focused && list.length > 0);
      });
  }

  onInput(text: string): void {
    this.value.set(text);
    const q = text.trim();
    if (q.length < 2) this.close();
    this.typed.next(q);
  }

  onFocus(): void {
    this.focused = true;
    if (this.items().length > 0 && this.value().trim().length >= 2) this.open.set(true);
  }

  onBlur(): void {
    this.focused = false;
    this.close();
  }

  /** Hides the list. (Must not touch `focused`: the box is still focused while you keep typing.) */
  close(): void {
    this.open.set(false);
    this.active.set(-1);
  }

  /** Keeps the highlighted option visible when the list scrolls. */
  private scrollToActive(): void {
    setTimeout(() => document.getElementById(this.activeId() ?? '')?.scrollIntoView({ block: 'nearest' }));
  }

  choose(s: Suggestion): void {
    this.value.set(s.query);
    this.items.set([]);
    this.open.set(false);
    this.active.set(-1);
  }

  onKey(e: KeyboardEvent): void {
    const n = this.items().length;
    switch (e.key) {
      case 'ArrowDown':
        if (!n) return;
        e.preventDefault();
        this.open.set(true);
        this.active.set((this.active() + 1) % n);
        this.scrollToActive();
        break;
      case 'ArrowUp':
        if (!n) return;
        e.preventDefault();
        this.open.set(true);
        this.active.set(this.active() <= 0 ? n - 1 : this.active() - 1);
        this.scrollToActive();
        break;
      case 'Enter':
        if (this.open() && this.active() >= 0) {
          e.preventDefault(); // pick the suggestion instead of submitting the form
          this.choose(this.items()[this.active()]);
        }
        break;
      case 'Escape':
        if (this.open()) {
          e.preventDefault();
          this.open.set(false);
          this.active.set(-1);
        }
        break;
    }
  }
}
