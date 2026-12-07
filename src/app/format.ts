import { Moment } from './models';

const ordinal = (d: number): string => {
  const rem = d % 100;
  if (rem >= 11 && rem <= 13) return `${d}th`;
  return `${d}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[d % 10] ?? 'th'}`;
};

/** Clock time, weekday and date of an instant in one time zone (the user's own if `timeZone` is omitted). */
function clock(d: Date, timeZone?: string) {
  const zone = timeZone ? { timeZone } : {};
  const tidy = (t: string) => t.replace(/[\u00a0\u202f]/g, ' ');
  const time = tidy(d.toLocaleTimeString('en-US', { ...zone, hour: 'numeric', minute: '2-digit' }));
  const abbr = tidy(d.toLocaleTimeString('en-US', { ...zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }))
    .slice(time.length)
    .trim();
  return {
    time,
    abbr,
    weekday: d.toLocaleDateString('en-US', { ...zone, weekday: 'long' }).toLowerCase(),
    month: d.toLocaleDateString('en-US', { ...zone, month: 'long' }).toLowerCase(),
    day: Number(d.toLocaleDateString('en-US', { ...zone, day: 'numeric' })),
  };
}

/**
 * "seattle, wa at 5:57 PM PST, tuesday, december 1st" when the city's clock and the user's clock agree,
 * otherwise "seattle, wa at 5:57 PM PST (8:57 PM EST your time), tuesday, december 1st".
 * (If the viewer's day is different from the city's, their weekday is added: "(2:30 AM EST your time, wednesday)".)
 */
export function formatMomentTitle(moment: Moment): string {
  const d = moment.capturedAt;
  const mine = clock(d);
  let city = mine;
  if (moment.timeZone) {
    try {
      city = clock(d, moment.timeZone);
    } catch {
      /* unknown zone name: fall back to the user's clock */
    }
  }

  const sameDay = mine.weekday === city.weekday && mine.day === city.day && mine.month === city.month;
  const sameClock = mine.time === city.time && sameDay;

  const cityTime = `${city.time} ${city.abbr}`.trim();
  let yours = '';
  if (!sameClock) {
    yours = ` (${mine.time} ${mine.abbr}`.trimEnd() + ' your time' + (sameDay ? '' : `, ${mine.weekday}`) + ')';
  }
  return `${moment.label} at ${cityTime}${yours}, ${city.weekday}, ${city.month} ${ordinal(city.day)}`;
}

/** Unique attribution lines, e.g. ["SDOT", "WSDOT"] */
export function attributions(moment: Moment): string[] {
  const set = new Set(moment.captures.map((c) => c.attribution.replace(/^camera:\s*/i, '').trim()).filter(Boolean));
  return [...set];
}
