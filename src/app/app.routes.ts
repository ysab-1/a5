import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { HomeComponent } from './pages/home.component';
import { LoadingComponent } from './pages/loading.component';
import { MomentComponent } from './pages/moment.component';
import { MomentService } from './moment.service';

/** The moment page only makes sense once captures exist; otherwise go back home. */
const hasMoment = () => (inject(MomentService).moment() ? true : inject(Router).createUrlTree(['/']));
const hasRequest = () => (inject(MomentService).destination() ? true : inject(Router).createUrlTree(['/']));

export const routes: Routes = [
  { path: '', component: HomeComponent, title: 'see u at home' },
  { path: 'loading', component: LoadingComponent, canActivate: [hasRequest], title: 'loading your moment · see u at home' },
  { path: 'moment', component: MomentComponent, canActivate: [hasMoment], title: 'a moment at home · see u at home' },
  { path: '**', redirectTo: '' },
];
