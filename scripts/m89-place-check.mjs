/**
 * Check that ancient rows sit inside the country they state and the country their label names, that a
 * site name is not just a fragment of a longer word in the label, and that a site the label names is
 * where the archives put it. Earlier builds matched place names as fragments, which put "Baltic" burials in Baltistan and a burial from Lucena in Argentina.
 *
 * Rebuild the borders with: node scripts/m89-place-check.mjs --build <ne_50m_admin_0_countries.geojson>
 */

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BORDERS_PATH = path.join(HERE, 'country-borders.json');
const LABEL_PLACES_PATH = path.join(HERE, 'm89-label-places.tsv');
/** Border points are thinned to 0.3 degrees, and some published coordinates are rounded as coarsely. */
const TOLERANCE_KM = 80;
const THINNING_DEG = 0.3;

/** Names that the corpus uses for a country, or for a region inside one. */
const COUNTRY_ALIASES = Object.freeze({
  USA: 'United States', England: 'United Kingdom', Scotland: 'United Kingdom', Wales: 'United Kingdom', Czech: 'Czechia', CZE: 'Czechia',
  Swiss: 'Switzerland', ITA: 'Italy', GEO: 'Georgia', ARM: 'Armenia', Korea: 'South Korea', SouthKorea: 'South Korea',
  PapuaNewGuinea: 'Papua New Guinea', FederatedStatesofMicronesia: 'Federated States of Micronesia',
  'DR Congo': 'Democratic Republic of the Congo', DemocraticRepublicoftheCongo: 'Democratic Republic of the Congo',
  Guam: 'United States', 'Northern Mariana Islands': 'United States', 'Channel Islands': 'United Kingdom', ChannelIslands: 'United Kingdom',
  Tibet: 'China', Xinjiang: 'China', Bashkortostan: 'Russia', Chelyabinsk: 'Russia', Krasnodar: 'Russia', Sakha: 'Russia', Primorye: 'Russia',
});

/** Border names that differ from the corpus's, and territories that the corpus files under a larger country. */
const BORDER_NAMES = Object.freeze({
  'United States of America': 'United States', Guam: 'United States', 'Northern Mariana Islands': 'United States', 'Puerto Rico': 'United States',
  'Isle of Man': 'United Kingdom', Jersey: 'United Kingdom', Guernsey: 'United Kingdom', 'Republic of Serbia': 'Serbia',
  'United Republic of Tanzania': 'Tanzania', 'The Bahamas': 'Bahamas', 'Curaçao': 'Curacao',
});

/** Rows that skip the country and fragment checks: published positions that lie outside today's border on purpose or by the precision of the source. */
const ACCEPTED = Object.freeze([
  [/^Netherlands_Mesolithic_dog/, 'Doggerland, now under the North Sea'],
  [/Crimea|Chersones/, 'Crimea'],
  [/Starounetice/, 'Starounetice is the early form of the Unetice culture'],
  [/Liangdao|^Taiwan_(?:8000BP|EN_p\d+BCE_ld)|Penghu/, 'islands too small for the simplified borders'],
  [/^Vanuatu_|^Bahamas_/, 'islands too small for the simplified borders'],
  [/^Argentina_(?:StraitofMagellan|NorthTierradelFiego)/, 'the Strait of Magellan border'],
  [/^Poland_BA_Komarow/, 'Komarow lies in Ukraine; the authors group it with Poland'],
  [/^Swiss_FN_/, 'Singen lies in Germany; the authors group it with Switzerland'],
  [/^Kyrgyzstan_TianShan_Saka/, 'published Tian Shan position in Kazakhstan'],
  [/^Norway_(?:Aunvollen|Fauskland)/, 'published position just inside Sweden'],
]);

const fold = v => String(v ?? '').replace(/[łŁ]/g, 'l').replace(/[øØ]/g, 'o').replace(/[đĐ]/g, 'd').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const lonGap = d => Math.abs(((d + 540) % 360) - 180);

export function readBorders(file = BORDERS_PATH) {
  return new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8')).countries));
}

function isInside(row, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > row.lat !== yj > row.lat && row.lon < ((xj - xi) * (row.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance in km from a row to a country, or 0 when it lies inside. */
export function kmOutside(row, rings) {
  let best = Infinity;
  const scale = Math.cos((row.lat * Math.PI) / 180);
  for (const ring of rings) {
    if (isInside(row, ring)) return 0;
    for (const [lon, lat] of ring) best = Math.min(best, Math.hypot(lat - row.lat, lonGap(lon - row.lon) * scale) * 111.2);
  }
  return best;
}

/** The border entry for a name such as "Eastern Austria (Avar period)", or null for a wider region. */
export function countryNamed(name, borders) {
  const known = COUNTRY_ALIASES[name] ?? name;
  if (borders.has(known)) return known;
  const inside = [...borders.keys()].filter(c => ` ${known.replace(/[^\p{L}]+/gu, ' ')} `.includes(` ${c} `));
  return inside.length === 1 ? inside[0] : null;
}

/** A site found only inside a longer word is not named by the label, as with "Balti" in "Baltic". */
export function fragmentHost(row) {
  const site = fold(row.site.split(/[(,;/]/)[0]);
  if (site.length < 4 || site === fold(row.country)) return null;
  const words = row.groupId.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  // "LateDawenkou" is two words written together, so split it before comparing.
  const parts = words.flatMap(w => w.split(/(?<=\p{Ll})(?=\p{Lu})/u)).map(fold);
  for (let i = 0; i < parts.length; i++) {
    for (let k = 1; k <= 5; k++) if (parts.slice(i, i + k).join('') === site) return null;
  }
  const host = words.find(w => fold(w).includes(site));
  if (!host || fold(host) === fold(row.country)) return null;
  if (fold(host.slice(0, site.length)) === site && /\p{Lu}/u.test(host[site.length])) return null;
  // "xingyim4" is a sample from Xingyi, and "Yashkulsky" is the adjective of Yashkul.
  const isDerived = new RegExp(`^${site}(?:[a-z]?\\d.*|o|iy|sky|skiy)$`).test(fold(host));
  return isDerived ? null : host;
}

/** True for rows with a known exception, which skip the country and fragment checks. */
export const skipsPlaceCheck = row => ACCEPTED.some(([re]) => re.test(row.groupId) || re.test(row.site));

/** Every problem with where a row is placed, as short messages. */
export function placeProblems(row, borders) {
  if (skipsPlaceCheck(row)) return [];
  const problems = [];
  const stated = countryNamed(row.country, borders);
  const labelled = countryNamed(row.groupId.split(/[_.]/)[0], borders);
  for (const [name, source] of [[stated, 'stated country'], [labelled === stated ? null : labelled, 'label']]) {
    const km = name ? kmOutside(row, borders.get(name)) : 0;
    if (km > TOLERANCE_KM) problems.push(`${Math.round(km)} km outside ${name} (${source})`);
  }
  const host = fragmentHost(row);
  if (host) problems.push(`site "${row.site}" is only part of "${host}"`);
  return problems;
}

/** Ledger place names that are a region, a culture, or a whole city district rather than one site. */
const NOT_A_SITE = new Set([
  'okunevo', 'angara', 'hallstatt', 'northcaucasus', 'mariupol', 'kongemose', 'peloponnese', 'krasnoyarsk', 'california', 'honshu', 'veneto', 'pampas',
  'tiwanaku', 'lagalgada', 'argolid', 'tenerife', 'cusco', 'mecklenburgvorpommern', 'chanka', 'beifang', 'kamenka1', 'bavaria', 'alaska', 'montana', 'abruzzo',
]);
const NAMED_PLACE_DEG = 0.5;

/** Places that the archives put at one position, by folded name. */
export function readLocalities(ledger) {
  const out = new Map();
  for (const [name, people] of Map.groupBy(ledger.filter(p => p.place.length >= 5 && Number.isFinite(p.lat) && Number.isFinite(p.lon)), p => p.place)) {
    const [first] = people;
    if (!NOT_A_SITE.has(name) && people.every(p => Math.hypot(p.lat - first.lat, p.lon - first.lon) <= 0.3)) out.set(name, { lat: first.lat, lon: first.lon });
  }
  return out;
}

/** The site that a row's label names, when the archives put it elsewhere in the same country, or null. */
function namedElsewhere(row, localities, borders) {
  const parts = row.groupId.replace(/\([^()]*\)/g, '').split(/[_\s]+/).filter(Boolean);
  let best = null;
  for (let i = 1; i < parts.length; i++) {
    for (let j = i; j < Math.min(parts.length, i + 4); j++) {
      const name = fold(parts.slice(i, j + 1).join(''));
      if (localities.has(name) && name.length > (best?.name.length ?? 0)) best = { name, site: parts.slice(i, j + 1).join(' '), ...localities.get(name) };
    }
  }
  if (!best || fold(row.site).includes(best.name)) return null;
  const country = countryNamed(parts[0], borders) ?? countryNamed(row.country, borders);
  if (!country || kmOutside(best, borders.get(country)) > TOLERANCE_KM) return null;
  const deg = Math.hypot(best.lat - row.lat, lonGap(best.lon - row.lon) * Math.cos((row.lat * Math.PI) / 180));
  return deg > NAMED_PLACE_DEG ? best : null;
}

/** Ledger place names that hold several sites, or that a label uses for a culture. */
const WIDE_PLACE = new Set([
  'andalusia', 'cambridgeshire', 'crete', 'murcia', 'hetian', 'langeland', 'newmexico', 'kilifi', 'samana', 'lombardy', 'balearicislands', 'barcelona',
  'madrid', 'lisbon', 'prague', 'hautrhin', 'buryatia', 'gumelnita', 'swifterbant', 'swifterbants2', 'sardinia', 'sicily',
]);
const SITE_ALIASES = { alalakh: 'tellatchana' };
const AVERAGE_SITE_KM = 600;

/**
 * The archive place that an average is named after, or null. The label holds the whole name, or a word that
 * starts it, as "Nepluyevsky" starts "Nepluyevsky barrow necropolis", or ends in it, as "Kaman-Kalehoyuk" does.
 */
export function siteOfAverage(row, localities) {
  const parts = plainLabel(row.groupId).split(/[_\s]+/).filter(Boolean);
  let best = null;
  const offer = (name, word) => {
    const place = localities.get(name);
    if (word.length > (best?.word.length ?? 0) && !WIDE_PLACE.has(name) && kmBetween(row, place) <= AVERAGE_SITE_KM) best = { name, word, ...place };
  };
  for (let i = 1; i < parts.length; i++) {
    for (let j = i; j < Math.min(parts.length, i + 4); j++) {
      const words = parts.slice(i, j + 1);
      const word = SITE_ALIASES[fold(words.join(''))] ?? fold(words.join(''));
      if (word.length < 5) continue;
      if (localities.has(word)) offer(word, word);
      else if (word.length >= 7 && !words.every(isPeriod)) {
        for (const name of localities.keys()) if (name.startsWith(word) || (name.length >= 8 && word.endsWith(name))) offer(name, word);
      }
    }
  }
  return best;
}

export const kmBetween = (a, b) => Math.hypot(a.lat - b.lat, lonGap(a.lon - b.lon) * Math.cos((a.lat * Math.PI) / 180)) * 111.2;
const plainLabel = groupId => groupId.replace(/_?\([^()]*\)/g, '');

/** The reviewed places of `m89-label-places.tsv`, in file order. */
export function readLabelPlaces(file = LABEL_PLACES_PATH) {
  return readFileSync(file, 'utf8').split(/\r?\n/).filter(l => l && !l.startsWith('#')).map(line => {
    const [start, site, lat, lon, km] = line.split('\t');
    return { start: plainLabel(start), site, lat: Number(lat), lon: Number(lon), km: Number(km) };
  });
}

function reviewedPlace(row, places) {
  const label = plainLabel(row.groupId);
  return places.find(p => label.startsWith(p.start));
}

/** The place that a row's label names when the row stands too far from it, or null. A reviewed place outranks the archives' list. */
export function placeFromLabel(row, places, localities, borders) {
  const place = reviewedPlace(row, places);
  if (!place) return namedElsewhere(row, localities, borders);
  return kmBetween(row, place) > place.km ? place : null;
}

/** The site name that a row's label supports when its own is borrowed, or null. */
export function siteNameFromLabel(row, places) {
  const site = siteFromLabel(row) && (reviewedPlace(row, places)?.site ?? siteFromLabel(row));
  return site && site !== row.site ? site : null;
}

const PERIOD_CODE_RE = /^(?:(?:E|M|L|EM|ML|LN|MLN)?(?:N|C|CA|BA|IA|MA|UP|HP|LSA|VA)\d?|PPN[A-C]?|EMN|EMA|LMA|EIP|LIP|LH|LBIA|ECA|LA|Meso|Neo|[a-z]?\d.*|o\w*|w5|t2|SG|AG|DG|TW|HG|WHG|EHG)$/;
const PERIOD_WORD_RE = /^(?:Early|Late|High|Middle|Final|Initial|Upper|Lower|Pre|Post|New|Old|Proto|Classical|Classic|Archaic|Hellenistic|Roman|Empire|Republic|Imperial|Kingdom|Dynasty|Period|Age|Date|Conflict|Uncertain|Possible|Probable|Transitional|Transition|Earlier|Later|and|or|Profile|Mixed|Chalcolithic|Eneolithic|Neolithic|Mesolithic|Epipaleolithic|Paleolithic|Megalithic|Antiquity|Migration|Medieval|Modern|Historical|Historic|Colonial|Bronze|Iron|Golden|Viking|PreRoman|PostMedieval|PostRoman)$/;
const CULTURE_WORD_RE = /^(?:Unetice|Avar|Hun|Gothic|Ostrogoth|Visigothic|Visigoth|LateVisigothic|Lombards?|Langobards?|Merovingian|Carolingian|Slav|Scythian|Sarmatian|\w*Sarmatian|LateScythian|NonScythian|Saxon|\w*AngloSaxon|Pict|Pictish|Punic|Phoenician|Etruscan|LaTene|Tene|La_Tene|Hallstatt|Urnfield|Tumulus|Catacomb|Yamnaya|Srubnaya|Alakul|Andronovo|Sintashta|Fatyanovo|BellBeaker|LBK|Funnelbeaker|Baalberge|Trypillian?|Jomon|LateJomon|InitialJomon|Yakut|Guanche|African|Muslim|Jewish|Elite|Soldier|Mummy|Karasuk|Volosovo|Pyanoborskaya|GoldenAge|KulunAtakh|Christian|ChristianByzantine|Byzantine|ChristianOrJewish|EarlyRoman|LateRoman|LateArchaic|LateHellenistic|EarlyPolada|Polada|Conqueror|Impressa|Baden|Natufian|Bodrogkeresztur|Lengyel|Trzciniec|Wielbark|Maykop|Steppe|Lola|Chemurchek|Glazkovo|Isakovo|Kimak|Kipchak|Cuman|Crimean|Khanate|Horde|Tatar|Rurikid|Tashtyk|Sargat|Mazunino|Vekerzug|Xiongnu|Xianbei|Uyuk|Pazyryk|Croat|Holy|Pogrom|Khazar|SteppePastoralist|Chulmun|Dolmen|Argaric|Argar|PittedWare|Ymyiakhtakh|Ymyyakhtakh|Okhotsk|Seima|Turbino|Yelunin|LateMesolithic|EarlyApennine|Protoapennine|Changshan|Xiajiadian|Gaochang|Uyghur|Date|EarlyChristian|EarlyColonial|MingDyansty|Avar|LateAvar|LateEpigravettian|PostCardial|Meotian|Beaker|Gravettian|Magdalenian|\w*Epigravettian|Yangshao|\w*Yangshao|Longshan|\w*Dawenkou|Qijia|Siwa|Banshan|Xichengyi|Shimao|preShimao|Hongshan|Erlitou|Liangzhu|Songze|MaQiao|Zhou|Shang|Qin|Han|Wei|Sui|Tang|Song|Yuan|Ming|Qing|Jin|Khan|Warring|States|Spring|Autumn|SpringAndAutumn|WarringStates|\w+(?:Dynasty|Dyansty|Period|Zhou|Qing|Ming|Medieval|Modern|Antiquity|N|IA|BA|LN|Neolithic|Paleolithic|BronzeAge|IronAge))$/;
const isPeriod = word => word.split(/[-/&]/).filter(Boolean).every(w => PERIOD_CODE_RE.test(w) || PERIOD_WORD_RE.test(w) || CULTURE_WORD_RE.test(w));

/**
 * A row that cites only the AADR paper may carry a site name that an older build borrowed from the nearest
 * known site. Returns the place words of its label instead, or null when the site is fine or the label names none.
 */
function siteFromLabel(row) {
  const site = fold(row.site.split(/[(,;/]/)[0]);
  const label = plainLabel(row.groupId);
  if (site === fold(row.country) || fold(label).includes(site) || fold(row.site).split(/\W/).some(w => w.length >= 5 && fold(label).includes(w))) return null;
  // "Bacho Kiro cave" already is the place of "Bacho_Kiro".
  if (label.split('_').slice(1).some(w => !isPeriod(w) && fold(w).length >= 5 && site.includes(fold(w)))) return null;
  const words = label.replace(/\.(?:AG|SG|DG|TW|HO).*$/, '').replace(/_p\d+B?CE.*$/, '').replace(/_(?:ad|bc)(?:_.*)?$/i, '').split('_').slice(1);
  while (words.length > 0 && /^[a-z\d]/.test(words.at(-1))) words.pop();
  const place = words.filter(w => !isPeriod(w)).join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ (?:Western|Eastern|Northern|Country|Town)$/, '');
  return place.length >= 4 && fold(place) !== site ? place : null;
}

function build(source) {
  const countries = {};
  for (const { properties: p, geometry: g } of JSON.parse(readFileSync(source, 'utf8')).features) {
    const name = BORDER_NAMES[p.ADMIN] ?? p.ADMIN;
    const rings = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(([outer]) => {
      const kept = [];
      for (const point of outer) {
        const last = kept.at(-1);
        if (!last || Math.hypot(point[0] - last[0], point[1] - last[1]) >= THINNING_DEG) kept.push(point.map(v => Math.round(v * 100) / 100));
      }
      return kept;
    });
    countries[name] = [...(countries[name] ?? []), ...rings];
  }
  const sorted = Object.fromEntries(Object.entries(countries).sort(([a], [b]) => (a < b ? -1 : 1)));
  const provenance = 'Natural Earth 1:50m Admin 0 Countries v5.1.2, public domain, outer rings thinned to 0.3 degrees';
  writeFileSync(BORDERS_PATH, `${JSON.stringify({ source: provenance, countries: sorted })}\n`);
  console.log(`[place-check] ${Object.keys(sorted).length} countries`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv[2] === '--build') build(process.argv[3]);
