import { AfterViewInit, Directive, ElementRef, inject } from '@angular/core';

/**
 * Moves keyboard / screen-reader focus to a page's heading when the page appears.
 * In a single-page app the browser doesn't do this on its own, so a screen reader user
 * would otherwise not hear that the screen changed.
 */
@Directive({ selector: '[appFocusOnInit]', standalone: true })
export class FocusOnInitDirective implements AfterViewInit {
  private el = inject<ElementRef<HTMLElement>>(ElementRef);

  ngAfterViewInit(): void {
    this.el.nativeElement.focus({ preventScroll: true });
  }
}
