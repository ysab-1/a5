import { Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { FocusOnInitDirective } from '../focus-on-init.directive';
import { MomentService } from '../moment.service';

const MIN_VISIBLE_MS = 2200; // keep the loading screen on long enough to be seen, even if the cameras answer instantly

@Component({
  selector: 'app-loading',
  standalone: true,
  imports: [FocusOnInitDirective],
  template: `
    <main id="main" class="loading" role="status" aria-live="polite">
      <h1 class="brand" tabindex="-1" appFocusOnInit>see u at home</h1>
      <p class="note">your captures will be ready shortly.</p>
    </main>
  `,
  styles: `
    .loading {
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 0 var(--gutter);
    }
    .brand { font-size: 24px; font-weight: 700; color: var(--olive); line-height: 1.2; }
    .note { font-size: 24px; font-weight: 400; color: var(--stone-deep); margin-top: 4px; animation: breathe 2.4s ease-in-out infinite; }
    @keyframes breathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
    @media (max-width: 600px) { .brand, .note { font-size: 20px; } }
    @media (prefers-reduced-motion: reduce) { .note { animation: none; } }
  `,
})
export class LoadingComponent implements OnInit {
  private svc = inject(MomentService);
  private router = inject(Router);

  async ngOnInit(): Promise<void> {
    const started = Date.now();
    const ok = await this.svc.fetchMoment();
    const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - started));
    await new Promise((resolve) => setTimeout(resolve, wait));
    // on success show the captures; otherwise go back to the form, which shows the error
    this.router.navigateByUrl(ok ? '/moment' : '/', { replaceUrl: true });
  }
}
