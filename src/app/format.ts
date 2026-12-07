import { Moment } from './models';

const ordinal = (d: number): string => {
  const rem = d % 100;
  if (rem >= 11 && rem <= 13) return `${d}th`;
  return `${d}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[d % 10] ?? 'th'}`;
};

/** Clock time, weekday and date of an instant in one time zone (the viewer's own if `timeZone` is omitted). */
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
 * "seattle, wa at 5:57 PM PST, tuesday, december 1st" when the city's clock and the viewer's clock agree,
 * otherwise "seattle, wa at 11:15 PM CST / 8:15 PM PST, tuesday, december 1st" (city first, then the viewer).
 * If the viewer's date is different from the city's, it adds "+1 day" or "-1 day": "11:30 PM PST / 2:30 AM EST +1 day".
 */
export function formatMomentTitle(moment: Moment): string {
  const d = moment.capturedAt;
  const mine = clock(d);
  let city = mine;
  if (moment.timeZone) {
    try {
      city = clock(d, moment.timeZone);
    } catch {
      /* unknown zone name: fall back to the viewer's clock */
    }
  }

  const sameDay = mine.weekday === city.weekday && mine.day === city.day && mine.month === city.month;
  const sameClock = mine.time === city.time && sameDay;

  const cityTime = `${city.time} ${city.abbr}`.trim();
  let yours = '';
  if (!sameClock) {
    // when the viewer's date differs from the city's, say which way ("+1 day" = their date is the next one)
    const WEEK = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const ahead = (WEEK.indexOf(mine.weekday) - WEEK.indexOf(city.weekday) + 7) % 7 === 1;
    yours = ` / ${`${mine.time} ${mine.abbr}`.trim()}${sameDay ? '' : ahead ? ' +1 day' : ' -1 day'}`;
  }
  return `${moment.label} at ${cityTime}${yours}, ${city.weekday}, ${city.month} ${ordinal(city.day)}`;
}

/** Unique attribution lines, e.g. ["SDOT", "WSDOT"] */
export function attributions(moment: Moment): string[] {
  const set = new Set(moment.captures.map((c) => c.attribution.replace(/^camera:\s*/i, '').trim()).filter(Boolean));
  return [...set];
}
