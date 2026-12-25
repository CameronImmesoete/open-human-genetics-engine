/**
 * Dates of ancient rows: the map periods, what a label says about its date, and dates an older build
 * made up. That build gave rows without a date a fixed year per period, with a range of 75 years or half
 * the period either way, which looks like a measurement.
 */

export const EPOCHS = [
  ['prehistoric', -100000, -3001], ['copper_bronze', -3000, -801], ['iron_age', -800, 249],
  ['migration', 250, 849], ['medieval', 850, 1499], ['early_modern', 1500, 1850],
];
export const epochOf = date => EPOCHS.find(([, lo, hi]) => date >= lo && date <= hi)?.[0];

/** Period names that cannot predate the given year. "PreImperialRoman" means the pre-Roman Iron Age. */
const LABEL_NOT_BEFORE = [
  [/viking|medieval|germanic|migration|(?<![bn])avar|merovingian|islamic/i, 200],
  [/(?<!preimperial)(?<!pre)(?<!BA_)roman(?!ia|elli|ov)/i, -550],
  [/late_?antiquity|ostrogoth|gepid|lombard|langobard|chernyakhiv|(?:^|_)hun(?=_|$)/i, 0],
  [/ottoman|early_?modern|post_?medieval|kaingang/i, 1200],
  [/yamnaya/i, -3500],
  [/(?:^|_)early_medieval/i, 400],
  [/(?:high|late)_?medieval/i, 800],
  [/phoenician|punic|la_?tene|hallstatt|(?<!_C)(?:^|_)[EML]?IA(?=_|$)/i, -1400],
  [/(?:^|_)(?:[EML]{1,2})?BA(?=_|$)/, -5000],
  [/(?:^|_)(?:EN|MN|LN|N)(?=_|$)/, -11000],
  [/(?<!^USA)_CA(?=_|$)/, -7500],
];

/** Period names that cannot postdate the given year. */
const LABEL_NOT_AFTER = [
  [/(?:^|_)PPN[A-C]?(?=_|$)/, -6600],
  [/(?:^|_)[IEL]?UP(?=_|$)|(?<![a-z])Gravettian|Aurignacian|Magdalenian|Solutrean/, -8500],
  [/(?:^|_)(?:EN|MN|LN|N)(?=_|$)|mesolithic|paleolithic|epigravettian/i, -500],
  // "Anatolian_BA_Profile" describes ancestry and "LBA_IA" spans two periods. Bronze Age lasts longest in Southeast Asia.
  [/(?:^|_)EM?BA(?=_(?!Profile|IA)|$)|(?:^|_)MBA(?=_(?!Profile|IA)|$)/, -700],
  [/(?:^|_)(?:[ML]{1,2})?BA(?=_(?!Profile|IA)|$)/, 200],
  [/(?<!^USA)(?:^|_)CA(?=_|$)|dagger_?period/i, -1200],
  [/la_?tene|hallstatt|phoenician|wielbark/i, 700],
  [/scythian|sarmatian|(?<![a-z])saka(?![a-z])/i, 500],
  [/ostrogoth|gepid|lombard|langobard|chernyakhiv|xianbei-hun|(?:^|_)hun(?=_|$)/i, 849],
  [/(?<![bn])avar(?![a-z])/i, 1000],
];

/** True when a label states a period or a BP age that the calendar date contradicts. */
export function labelConflictsWithDate(label, date) {
  if (LABEL_NOT_BEFORE.some(([re, year]) => re.test(label) && date < year)) return true;
  if (LABEL_NOT_AFTER.some(([re, year]) => re.test(label) && date > year)) return true;
  const bp = /(?<![A-Za-z0-9])(\d{3,5})[_\s-]*BP(?![A-Za-z0-9])/i.exec(label);
  return Boolean(bp && Number(bp[1]) <= 6000 && Math.abs(date - (1950 - Number(bp[1]))) > 700);
}

/**
 * True when no year in a row's range fits its label. A label with a date bin, as in "p3300BCE", states its
 * own date and may join several periods.
 */
export const isMisdated = r => !/_p\d+B?CE(?=_|$)/.test(r.groupId) &&
  [r.cal14cMinCe, r.dateMeanCe, r.cal14cMaxCe].every(year => labelConflictsWithDate(r.groupId, year));

const ASSUMED_YEARS = new Set([-5000, -1800, -200, 600, 1150, 1650]);
const ASSUMED_HALF_WIDTH = 75;
/** Another early build used some of the years with 50 years either way. Labels ending in "_bc_1800" state a date. */
const ASSUMED_NARROW_YEARS = new Set([-5000, -1800, 600]);

/** That build also wrote the middle of a period with half its length either way: [year, half width]. */
const ASSUMED_PERIODS = [[-2400, 1200], [-250, 550], [525, 225], [1100, 350]];

/** True for a year that an older build may have made up. */
export function isAssumedDate(r) {
  const width = r.dateMeanCe - r.cal14cMinCe;
  if (r.epoch === 'modern' || r.cal14cMaxCe - r.dateMeanCe !== width) return false;
  if (ASSUMED_PERIODS.some(([year, half]) => year === r.dateMeanCe && half === width) && !/_p\d+B?CE(?=_|$)/.test(r.groupId)) return true;
  return (width === ASSUMED_HALF_WIDTH && ASSUMED_YEARS.has(r.dateMeanCe)) ||
    (width === 50 && ASSUMED_NARROW_YEARS.has(r.dateMeanCe) && !/_(?:ad|bc)(?:_|$)/i.test(r.groupId));
}

/** True when a year looks made up and no archive person behind the row has it. */
export const isInventedDate = (r, people) => isAssumedDate(r) && !people.some(p => Math.abs(p.date - r.dateMeanCe) <= 1);

const DATED_WITHIN_DEG = 0.5;

/** What a row may claim when only its period is known. The oldest burials with such a label are Mesolithic. */
const PERIOD_START = { prehistoric: -10000 };

const isNear = (p, row) => Math.hypot(p.lat - row.lat, (p.lon - row.lon) * Math.cos((row.lat * Math.PI) / 180)) <= DATED_WITHIN_DEG;

/**
 * An average takes the dates of its people when all of them lie at its own place and outside its own range, by more
 * than 200 years. A label with a date bin states a date of its own and keeps it.
 */
export function redateByPeople(rows, peopleOf, isKnown) {
  let count = 0;
  for (const row of rows) {
    const people = peopleOf(row);
    if (row.epoch === 'modern' || row.n < 2 || isKnown(row) || people.length === 0 || /_p\d+B?CE(?=_|$)/.test(row.groupId)) continue;
    if (people.some(p => p.dateDoubt || !isNear(p, row) || (p.lo <= row.cal14cMaxCe + 200 && p.hi >= row.cal14cMinCe - 200))) continue;
    const date = Math.round(people.reduce((a, p) => a + p.date, 0) / people.length);
    if (!epochOf(date) || people.some(p => labelConflictsWithDate(row.groupId, p.date))) continue;
    Object.assign(row, { dateMeanCe: date, epoch: epochOf(date), cal14cMinCe: Math.round(Math.min(date, ...people.map(p => p.lo))), cal14cMaxCe: Math.round(Math.max(date, ...people.map(p => p.hi))) });
    count++;
  }
  return count;
}

/**
 * Replace made-up dates. A row that stands for archive people of its own place takes their date. Any other
 * states its whole period, and is held back when its label contradicts even that. So is a row that has no
 * person and whose own dates contradict its label. `peopleOf(row)` lists
 * the archive people behind a row. Returns the held rows and how many were settled each way.
 */
export function settleAssumedDates(rows, peopleOf, isKnown = () => false) {
  const held = rows.filter(r => r.epoch !== 'modern' && !isAssumedDate(r) && !isKnown(r) && isMisdated(r));
  const counts = { archive: 0, period: 0 };
  for (const row of rows.filter(isAssumedDate)) {
    // People from elsewhere in the country can back an average, but they do not date it.
    const people = peopleOf(row).filter(p => (isKnown(row) || isNear(p, row)) && !p.dateDoubt && epochOf(Math.round(p.date)) && !labelConflictsWithDate(row.groupId, p.date));
    const dates = people.map(p => p.date);
    if (dates.length > 0 && Math.max(...dates) - Math.min(...dates) <= 500) {
      const date = Math.round(dates.reduce((a, b) => a + b, 0) / dates.length);
      if (!isInventedDate(row, people)) continue;
      Object.assign(row, {
        dateMeanCe: date, epoch: epochOf(date),
        cal14cMinCe: Math.round(Math.min(date, ...people.map(p => p.lo))), cal14cMaxCe: Math.round(Math.max(date, ...people.map(p => p.hi))),
      });
      counts.archive++;
      continue;
    }
    // "Ostrogoth" fits the Migration Period only, so it corrects a wrong period too.
    const periods = EPOCHS.map(([name, first, last]) => {
      const start = PERIOD_START[name] ?? first;
      return { epoch: name, cal14cMinCe: start, cal14cMaxCe: last, dateMeanCe: Math.round((start + last) / 2) };
    });
    const fits = p => !labelConflictsWithDate(row.groupId, p.dateMeanCe);
    const own = periods.find(p => p.epoch === row.epoch);
    const others = periods.filter(fits);
    const period = fits(own) ? own : others.length === 1 ? others[0] : null;
    if (!period) held.push(row);
    else {
      Object.assign(row, period);
      counts.period++;
    }
  }
  return { held, ...counts };
}
