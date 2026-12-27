// Opening hours: reads the common OpenStreetMap forms ("Mo-Fr 08:00-21:00; Sa off"). No DOM. Times are always Toronto's.
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], LONG = 1440;
const DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su)', TOKEN = new RegExp(`\\s*(?:(${DAY}(?:-${DAY})?(?:\\s*,\\s*${DAY}(?:-${DAY})?)*)|(\\d\\d?):(\\d\\d)\\s*-\\s*(\\d\\d?):(\\d\\d)|(off|closed)|([;,]))`, 'y');

/** Seven lists of [open, close] in minutes, Monday first; a close past 1440 is after midnight. null when the text is not understood. */
export function parse(text) {
  if (!text) return null; if (text.trim() === '24/7') return DAYS.map(() => [[0, LONG]]);
  const week = DAYS.map(() => []); let days = null, fresh = true, some = false; TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.trimEnd().length) {
    const m = TOKEN.exec(text); if (!m) return null;
    if (m[1]) { days = []; fresh = true; for (const part of m[1].split(',')) { const [a, b = a] = part.trim().split('-').map(d => DAYS.indexOf(d)); for (let d = a; ; d = (d + 1) % 7) { days.push(d); if (d === b) break; } } }
    else if (m[2] || m[6]) {
      const on = days || DAYS.map((_, i) => i); if (fresh) for (const d of on) week[d] = []; fresh = false; some = true;
      if (m[2]) { const a = +m[2] * 60 + +m[3]; let b = +m[4] * 60 + +m[5]; if (b <= a) b += LONG; for (const d of on) week[d].push([a, b]); }
    }
  }
  if (!some) return null;
  return week.map(r => r.sort((a, b) => a[0] - b[0]).reduce((l, [a, b]) => { const p = l.at(-1); if (p && a <= p[1]) p[1] = Math.max(p[1], b); else l.push([a, b]); return l; }, []));
}

const shift = (date, n) => new Date(Date.parse(date + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10), weekday = date => (new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7;
const FORM = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** The date and minute of the day it is in Toronto. */
export function toronto(now = new Date()) { const p = Object.fromEntries(FORM.formatToParts(now).map(x => [x.type, x.value])); return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute }; }

/** Ontario's public holidays, when posted hours often do not hold. */
export function holiday(date) {
  const [y, m, d] = date.split('-').map(Number), wd = weekday(date), nth = Math.ceil(d / 7);
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30, l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, k = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  if (shift(`${y}-${String(Math.floor(k / 31)).padStart(2, '0')}-${String(k % 31 + 1).padStart(2, '0')}`, -2) === date) return true; // Good Friday
  return ['1-1', '7-1', '12-25', '12-26'].includes(`${m}-${d}`) || (wd === 0 && ((m === 2 && nth === 3) || (m === 5 && d >= 18 && d <= 24) || (m === 9 && nth === 1) || (m === 10 && nth === 2)));
}

export const clock = t => { t %= LONG; const h = Math.floor(t / 60), m = t % 60; return t === 0 ? 'midnight' : t === 720 ? 'noon' : `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };
const hm = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).replace('.', '');

/** What to say about a place right now. spot: o hours, x dated exceptions, hs official. until: last day the official hours are for. → { is: open | closed | unsure | none, text } */
export function status(spot, until, now) {
  const week = spot.week === undefined ? parse(spot.o) : spot.week, { date, min } = toronto(now), out = (is, text) => ({ is, text });
  const day = d => { const e = (spot.x || []).find(([a, b]) => d >= a && d <= b); if (e) return e[2] === '?' ? '?' : e[2] ? parse(e[2])[weekday(d)] : []; if (!week || (spot.hs && until && d > until)) return null; return week[weekday(d)]; };
  const today = day(date); if (today === '?') return out('unsure', 'May be closed for the winter break');
  if (today === null) return out('none', week ? 'Hours outside term not listed' : 'Hours not listed');
  if (holiday(date) && week && !(spot.x || []).some(([a, b]) => date >= a && date <= b)) return out('unsure', 'Holiday today, hours may differ');
  const late = day(shift(date, -1)), now_ = [...(Array.isArray(late) ? late.map(([a, b]) => [a - LONG, b - LONG]) : []), ...today].find(([a, b]) => min >= a && min < b);
  if (now_) { let end = now_[1]; if (end === LONG) { const next = day(shift(date, 1)); if (Array.isArray(next) && next[0]?.[0] === 0) end = LONG + next[0][1]; } return out('open', end >= 2 * LONG ? 'Open 24 hours' : `Open until ${clock(end)}`); }
  for (let i = 0; i < 21; i++) {
    const d = shift(date, i), r = day(d); if (r === '?') break; const at = r?.find(([a]) => i || a > min); if (!at) { if (r === null) break; continue; }
    return out('closed', `Closed, opens ${i === 0 ? '' : i === 1 ? 'tomorrow at ' : i < 7 ? NAMES[weekday(d)] + ' at ' : hm(d) + ' at '}${clock(at[0])}`);
  }
  return out('closed', 'Closed now');
}

/** The week in as few lines as possible: [['Mon to Thu', '8 AM to 9 PM'], …]. */
export function table(week) {
  const say = r => (r.length ? r.map(([a, b]) => (a === 0 && b === LONG ? 'Open 24 hours' : `${clock(a)} to ${clock(b)}`)).join(', ') : 'Closed'), out = [];
  week.forEach((r, i) => { const t = say(r), p = out.at(-1); if (p && p.t === t) p.b = i; else out.push({ a: i, b: i, t }); });
  return out.map(({ a, b, t }) => [a === 0 && b === 6 ? 'Every day' : a === b ? NAMES[a] : `${NAMES[a]} to ${NAMES[b]}`, t]);
}
