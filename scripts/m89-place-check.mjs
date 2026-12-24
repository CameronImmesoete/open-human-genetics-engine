/**
 * Check that every ancient row sits inside the country it states, inside the country its label
 * names, and at a site that its label really mentions. Earlier builds matched place names as
 * fragments, which put "Baltic" burials in Baltistan and a burial from Lucena in Argentina.
 *
 * Rebuild the borders with: node scripts/m89-place-check.mjs --build <ne_50m_admin_0_countries.geojson>
 */

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BORDERS_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'country-borders.json');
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

/** Published positions that lie outside today's border on purpose or by the precision of the source. */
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

/** Every problem with where a row is placed, as short messages. */
export function placeProblems(row, borders) {
  if (ACCEPTED.some(([re]) => re.test(row.groupId) || re.test(row.site))) return [];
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
