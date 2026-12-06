import { Component, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { GradientMapComponent } from './gradient-map.component';
import { GradientVariant } from './gradient-config';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, GradientMapComponent],
  template: `
    <a class="skip-link" href="#main">skip to content</a>
    <app-gradient-map [variant]="variant()" />
    <router-outlet />
  `,
})
export class AppComponent {
  variant = signal<GradientVariant>('home');

  constructor() {
    inject(Router)
      .events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => {
        const url = e.urlAfterRedirects;
        this.variant.set(url.startsWith('/loading') ? 'loading' : url.startsWith('/moment') ? 'moment' : 'home');
      });
  }
}
