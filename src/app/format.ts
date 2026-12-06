import { Moment } from './models';

const ordinal = (d: number): string => {
  const rem = d % 100;
  if (rem >= 11 && rem <= 13) return `${d}th`;
  return `${d}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[d % 10] ?? 'th'}`;
};

/** "seattle, wa at 5:57 PM, tuesday, december 1st" */
export function formatMomentTitle(moment: Moment): string {
  const d = moment.capturedAt;
  const time = d
    .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
    .replace(/[  ]/g, ' ');
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
  const month = d.toLocaleDateString('en-US', { month: 'long' }).toLowerCase();
  return `${moment.label} at ${time}, ${weekday}, ${month} ${ordinal(d.getDate())}`;
}

/** Unique attribution lines, e.g. ["SDOT", "WSDOT"] */
export function attributions(moment: Moment): string[] {
  const set = new Set(moment.captures.map((c) => c.attribution.replace(/^camera:\s*/i, '').trim()).filter(Boolean));
  return [...set];
}
