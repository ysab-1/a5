import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Moment, SearchResponse } from './models';

export interface FieldError {
  field: 'destination' | 'count';
  message: string;
}

/** Holds the current request and the captures it produced, shared by all three pages. */
@Injectable({ providedIn: 'root' })
export class MomentService {
  private http = inject(HttpClient);

  destination = signal('');
  count = signal<number | null>(null);
  error = signal<FieldError | null>(null);
  moment = signal<Moment | null>(null);

  request(destination: string, count: number): void {
    this.destination.set(destination.trim());
    this.count.set(count);
    this.error.set(null);
    this.moment.set(null);
  }

  reset(): void {
    this.destination.set('');
    this.count.set(null);
    this.error.set(null);
    this.moment.set(null);
  }

  /** Looks up cameras for the current request. Returns true when a moment is ready. */
  async fetchMoment(): Promise<boolean> {
    const q = this.destination();
    const n = this.count() ?? 9;
    try {
      const res = await firstValueFrom(this.http.get<SearchResponse>('/api/search', { params: { q, n } }));

      if (res.total === 0) {
        this.fail('destination', `we couldn't find any live cameras for “${q}”. try a city like “seattle, wa”.`);
        return false;
      }
      if (res.total < n) {
        this.fail('count', `sorry, you can have no more than ${res.total} capture${res.total === 1 ? '' : 's'} for this destination.`);
        return false;
      }

      this.moment.set({
        label: res.label,
        timeZone: res.timeZone ?? null,
        capturedAt: new Date(),
        captures: res.cameras.map((c) => ({
          id: c.id,
          name: c.name,
          label: c.name.toLowerCase(),
          attribution: c.attribution,
          imageUrl: c.image,
        })),
      });
      return true;
    } catch (err) {
      const code = err instanceof HttpErrorResponse ? err.error?.error : null;
      if (code === 'needs_state') {
        this.fail('destination', 'add a state so we know where to look, like “i-5, wa” or “aurora ave, wa”.');
      } else if (code === 'rate_limited') {
        this.fail('destination', 'the camera service is busy right now. give it a minute and try again.');
      } else {
        this.fail('destination', 'we couldn’t reach the cameras just now. is the relay server running? try again in a moment.');
      }
      return false;
    }
  }

  private fail(field: FieldError['field'], message: string): void {
    this.error.set({ field, message });
  }
}