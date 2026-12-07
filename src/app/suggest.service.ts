import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, of } from 'rxjs';

export interface Suggestion {
  kind: 'City' | 'State' | 'Highway' | 'Location';
  /** main text, e.g. "Seattle" */
  label: string;
  /** state name shown on the right, e.g. "Washington" (empty for states) */
  region: string;
  /** what goes into the search box when chosen, e.g. "Seattle, WA" */
  query: string;
}

@Injectable({ providedIn: 'root' })
export class SuggestService {
  private http = inject(HttpClient);

  /** Suggestions for what has been typed so far. Never errors: no suggestions is fine. */
  suggest(q: string): Observable<Suggestion[]> {
    return this.http.get<Suggestion[]>('/api/suggest', { params: { q } }).pipe(catchError(() => of([])));
  }
}
