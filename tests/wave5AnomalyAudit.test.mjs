import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(moduleFile) {
  return import(pathToFileURL(path.join(DIST_DIR, moduleFile)).href);
}

const datasets = await importDist('datasets.js');
const citations = await importDist('citations.js');
const extendedCorpus = await importDist('extendedCorpus.js');
const corpusShards = await importDist('corpusShards.js');
const prehistoricShard = await importDist('prehistoricAtlasShard.js');
const worldScopes = await importDist('worldScopes.js');
const worldGeo = await importDist('worldGeo.js');
const solver = await importDist('solver.js');
const kriging = await importDist('kriging.js');

const REGIONAL_SCOPES = [
  'europe',
  'mena',
  'south_asia',
  'east_asia',
  'southeast_asia',
  'sub_saharan_africa',
  'americas',
];
const ANCIENT_EPOCHS = ['copper_bronze', 'iron_age', 'migration', 'medieval'];
const LEAF_SHARD_FILES = [
  'shardEuropeCopperBronze.js',
  'shardEuropeIronAge.js',
  'shardEuropeMigration.js',
  'shardEuropeMedieval.js',
  'shardEuropeModern.js',
  'shardMenaAncient.js',
  'shardMenaModern.js',
  'shardSouthAsiaAncient.js',
  'shardSouthAsiaModern.js',
  'shardEastAsiaAncient.js',
  'shardEastAsiaModern.js',
  'shardSoutheastAsia.js',
  'shardSubSaharanAfrica.js',
  'shardAmericas.js',
];

const EXPLICIT_CANARY_IDS = new Set([
  'xmod_afrikaner',
  'xmod_abazin',
  'xmod_adiyan_kerala',
  'xmod_altai_kizhi',
  'xmod_aeta',
  'xmod_xegwi',
  'xmod_algonquin_european_mixed',
]);

const VERIFIED_ENDEMIC_SINGLETON_RE =
  /\b(?:nuwayrat|mota|onge|jarawa|oakhurst|ballito|kasteelberg|nebira|eriama|watom|australian|murray|shum_?laka|chencherere)\b/i;

function euclidean25(a, b) {
  let sum = 0;
  for (let i = 0; i < 25; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function medianSorted(sorted) {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function parseApproxYearFromDateRange(dateRange) {
  const s = String(dateRange ?? '');
  const nums = [...s.matchAll(/(\d{2,4})\s*(BCE|BC|CE|AD)?/gi)];
  if (nums.length === 0) return null;
  const vals = [];
  const globalBce = /\b(?:BCE|BC)\b/i.test(s) && !/\b(?:CE|AD)\b/i.test(s);
  for (const nm of nums) {
    const v = Number(nm[1]);
    if (!Number.isFinite(v)) continue;
    const era = nm[2] ? nm[2].toUpperCase() : globalBce ? 'BCE' : 'CE';
    vals.push(era === 'BCE' || era === 'BC' ? -v : v);
  }
  if (vals.length === 0) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

const ALL_MODERN = extendedCorpus.ALL_MODERN_POPULATIONS;
const ALL_ANCIENT = extendedCorpus.ALL_ANCIENT_COHORTS;
const CORE_MOD_IDS = new Set(datasets.MODERN_POPULATIONS.map(m => m.id));
const CORE_ANC_IDS = new Set(datasets.ANCIENT_COHORTS.map(c => c.id));

describe('Wave 5 (v1.13.0 m11-4 + m11-5) Zero-Anomaly Hard Gates & Red-Team Audit Suite', () => {
  it('Assertion 1: enforces zero historical anomalies, zero simulated/synthetic/unpublished IDs, and zero commercial kits across all cohorts', () => {
    const bannedIdOrKeyRe =
      /(?:^|[._\-\s()])(?:hg01527|hg01791|sim|scaled_sim|gedmatch|simulated|synthetic|artificial|akbari2026unpublished|unpublished)(?:$|[._\-\s()])|\bxmod_kom\b|^EXPL\d+/i;

    const hits = [];
    for (const rec of [...ALL_MODERN, ...ALL_ANCIENT]) {
      const hay = `${rec.id} ${rec.rawKey} ${rec.display}`;
      if (bannedIdOrKeyRe.test(hay)) {
        hits.push(`${rec.id} (${rec.rawKey})`);
      }
      assert.equal(rec.coords.length, 25, `${rec.id} must have 25 G25 components`);
      let normSq = 0;
      for (let k = 0; k < 25; k++) {
        assert.ok(Number.isFinite(rec.coords[k]), `${rec.id} coords[${k}] non-finite`);
        assert.ok(Math.abs(rec.coords[k]) <= 0.8, `${rec.id} coords[${k}] exceeds +/-0.80`);
        normSq += rec.coords[k] * rec.coords[k];
      }
      const norm = Math.sqrt(normSq);
      assert.ok(norm >= 0.1 && norm <= 0.85, `${rec.id} norm ${norm.toFixed(4)} out of [0.10, 0.85]`);
    }
    assert.deepEqual(hits, [], `Found banned anomaly/simulated/unpublished cohorts: ${hits.slice(0, 10).join(', ')}`);
  });

  it('Assertion 2: enforces 100% Crossref primary DOI citation integrity with zero orphan citations', () => {
    const doiRe = /^10\.\d{4,9}\/\S+$/;
    const usedCitIds = new Set();

    for (const c of ALL_ANCIENT) {
      assert.ok(c.citationId, `Ancient cohort ${c.id} missing citationId`);
      const cit = citations.G25_CITATIONS[c.citationId];
      assert.ok(cit, `Ancient cohort ${c.id} references unknown citationId "${c.citationId}"`);
      assert.match(cit.doi, doiRe, `Invalid DOI on citation "${c.citationId}": ${cit.doi}`);
      assert.match(cit.url, /^https:\/\/doi\.org\/10\./, `Invalid DOI URL on "${c.citationId}"`);
      usedCitIds.add(c.citationId);
    }
    for (const m of extendedCorpus.EXTENDED_MODERN_POPULATIONS) {
      assert.ok(m.citationId, `Extended modern cohort ${m.id} missing citationId`);
      const cit = citations.G25_CITATIONS[m.citationId];
      assert.ok(cit, `Extended modern cohort ${m.id} references unknown citationId "${m.citationId}"`);
      assert.match(cit.doi, doiRe, `Invalid DOI on citation "${m.citationId}": ${cit.doi}`);
      usedCitIds.add(m.citationId);
    }
    for (const p of prehistoricShard.getPrehistoricAtlasCohorts()) {
      assert.ok(p.citationId, `Prehistoric cohort ${p.id} missing citationId`);
      const cit = citations.G25_CITATIONS[p.citationId];
      assert.ok(cit, `Prehistoric cohort ${p.id} references unknown citationId "${p.citationId}"`);
      assert.match(cit.doi, doiRe, `Invalid DOI on citation "${p.citationId}": ${cit.doi}`);
      assert.match(cit.url, /^https:\/\/doi\.org\/10\./, `Invalid DOI URL on "${p.citationId}"`);
      usedCitIds.add(p.citationId);
    }

    const orphans = Object.keys(citations.G25_CITATIONS).filter(id => !usedCitIds.has(id));
    assert.deepEqual(orphans, [], `Found orphan citations in G25_CITATIONS: ${orphans.join(', ')}`);
  });

  it('Assertion 3: enforces strict calibrated date-to-epoch windows with zero cross-epoch leakage', () => {
    const pureNeoRe =
      /(?:^|[_\s-])(?:EN|MN|EN_MN|Early_?Neolithic|Middle_?Neolithic|Megalithic|PassageTomb|CourtTomb|PortalTomb|TRB|Funnelbeaker|Globular_?Amphora|LBK|Cardial|Starcevo|Impressed|Narva)(?:$|[_\s-])/i;
    const metalRe =
      /(?:Yamnaya|Afanasievo|Steppe|Corded|Beaker|Maykop|Maikop|KuraAraxes|Eneolithic|Chalcolithic|Copper|Varna|Trypillia|Cucuteni|Usatove|Cernavoda|SredniStog|Baden|Vucedol|Minoan|Cycladic|Helladic|EBA|MBA|LBA|BA|Bronze|Unetice|Sintashta|Andronovo|BMAC|IVC|Longshan|Dawenkou|Shimao|Taosi|Qijia)/i;
    const modernLeakRe =
      /(?:^|[._\-\s()])(?:earlymodern|postmedieval|present_day|contemporary|historical_modern|qing_dynasty)(?:$|[._\-\s()])/i;

    const violations = [];
    for (const c of extendedCorpus.EXTENDED_ANCIENT_COHORTS) {
      const yr = parseApproxYearFromDateRange(c.dateRange);
      if (modernLeakRe.test(c.rawKey)) {
        violations.push(`modern_leak:${c.id}:${c.rawKey}`);
      }
      if (c.epoch === 'copper_bronze' && c.worldScope === 'europe' && yr !== null && yr < -2600) {
        if (pureNeoRe.test(c.rawKey) && !metalRe.test(c.rawKey)) {
          violations.push(`neolithic_in_bronze:${c.id}:${c.dateRange}:${c.rawKey}`);
        }
      }
      if (c.epoch === 'iron_age') {
        if (/(?:anglo[-_]?saxon|early_?medieval_?saxon)/i.test(c.rawKey)) {
          violations.push(`anglo_saxon_in_ia:${c.id}:${c.rawKey}`);
        }
        if (yr !== null && yr > 350) {
          violations.push(`late_date_in_ia:${c.id}:${c.dateRange}`);
        }
      }
      if (c.epoch === 'migration') {
        if (/(?:early)?viking|(?:^|[\s_\-.])norse(?:$|[\s_\-.])/i.test(c.rawKey)) {
          violations.push(`viking_in_migration:${c.id}:${c.rawKey}`);
        }
        if (yr !== null && yr > 800) {
          violations.push(`post_800_in_migration:${c.id}:${c.dateRange}`);
        }
      }
      if (c.epoch === 'medieval' && (c.worldScope === 'europe' || c.worldScope === 'mena')) {
        if (yr !== null && yr > 1525) {
          violations.push(`post_1500_in_med:${c.id}:${c.dateRange}`);
        }
      }
    }
    assert.deepEqual(violations, [], `Cross-epoch date violations: ${violations.slice(0, 10).join(', ')}`);
  });

  it('Assertion 4: enforces zero severe modern n <= 2 subgroup outliers (d > 0.12) and zero unquarantined K=6 modern anomalies', () => {
    // Part A: zero severe n <= 2 modern subgroup outliers at d > 0.12, z > 4.5
    const bySub = new Map();
    for (const m of ALL_MODERN) {
      const k = `${worldScopes.inferModernWorldScope(m)}|${m.subgroup}`;
      if (!bySub.has(k)) bySub.set(k, []);
      bySub.get(k).push(m);
    }
    const severeMod = [];
    for (const [k, items] of bySub.entries()) {
      if (items.length < 5) continue;
      const medVec = new Array(25);
      for (let d = 0; d < 25; d++) {
        medVec[d] = medianSorted(items.map(x => x.coords[d]).sort((a, b) => a - b));
      }
      const dists = items.map(x => euclidean25(x.coords, medVec));
      const medD = medianSorted([...dists].sort((a, b) => a - b));
      const mad = medianSorted(dists.map(d => Math.abs(d - medD)).sort((a, b) => a - b)) || 0.005;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (CORE_MOD_IDS.has(it.id) || EXPLICIT_CANARY_IDS.has(it.id)) continue;
        const nEff = it.n ?? 1;
        if (nEff > 2) continue;
        const z = (dists[i] - medD) / (1.4826 * mad);
        if (dists[i] > 0.12 && z > 4.5) {
          severeMod.push(`${it.id} (${it.rawKey}, ${k}, n=${nEff}, d=${dists[i].toFixed(3)}, z=${z.toFixed(1)})`);
        }
      }
    }
    assert.deepEqual(severeMod, [], `Found severe modern n<=2 subgroup outliers: ${severeMod.join('; ')}`);

    // Part B: zero unquarantined horizon-stratified K=6 modern n <= 2 outliers
    const k6ModFlags = [];
    for (const [k, items] of bySub.entries()) {
      if (items.length < 8) continue;
      const dK6s = items.map((it, idx) => {
        const nbrs = [];
        for (let j = 0; j < items.length; j++) {
          if (j === idx) continue;
          const km = haversineKm(it.lat, it.lon, items[j].lat, items[j].lon);
          if (km <= 800) nbrs.push({ km, d: euclidean25(it.coords, items[j].coords) });
        }
        if (nbrs.length < 3) return null;
        nbrs.sort((a, b) => a.km - b.km || a.d - b.d);
        const top = nbrs.slice(0, 6);
        return top.reduce((a, b) => a + b.d, 0) / top.length;
      });
      const valid = dK6s.filter(x => x !== null);
      if (valid.length < 8) continue;
      const medV = medianSorted([...valid].sort((a, b) => a - b));
      const madV = medianSorted(valid.map(x => Math.abs(x - medV)).sort((a, b) => a - b));
      const thresh = Math.max(0.055, medV + 3.5 * 1.4826 * madV);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (CORE_MOD_IDS.has(it.id) || EXPLICIT_CANARY_IDS.has(it.id)) continue;
        if ((it.n ?? 1) > 2) continue;
        if (dK6s[i] !== null && dK6s[i] > thresh + 1e-6) {
          k6ModFlags.push(`${it.id} (${it.rawKey}, dK6=${dK6s[i].toFixed(4)} > ${thresh.toFixed(4)})`);
        }
      }
    }
    assert.deepEqual(k6ModFlags, [], `Unquarantined modern K=6 anomalies: ${k6ModFlags.slice(0, 10).join('; ')}`);
  });

  it('Assertion 5: enforces zero unquarantined ancient K=6 outliers and zero ancient Kriging single-cell bullseye spikes across all 7 regions x 4 ancient epochs', async () => {
    const bySub = new Map();
    for (const c of ALL_ANCIENT) {
      const ws = worldScopes.inferAncientWorldScope(c);
      const ep = c.epoch ?? ANCIENT_EPOCHS.find(e => solver.cohortMatchesEpoch(c, e));
      const k = `${ws}|${ep}|${c.subgroup}`;
      if (!bySub.has(k)) bySub.set(k, []);
      bySub.get(k).push(c);
    }
    const k6AncFlags = [];
    for (const [k, items] of bySub.entries()) {
      if (items.length < 8) continue;
      const dK6s = items.map((it, idx) => {
        const nbrs = [];
        for (let j = 0; j < items.length; j++) {
          if (j === idx) continue;
          const km = haversineKm(it.lat, it.lon, items[j].lat, items[j].lon);
          if (km <= 800) nbrs.push({ km, d: euclidean25(it.coords, items[j].coords) });
        }
        if (nbrs.length < 3) return null;
        nbrs.sort((a, b) => a.km - b.km || a.d - b.d);
        const top = nbrs.slice(0, 6);
        return top.reduce((a, b) => a + b.d, 0) / top.length;
      });
      const valid = dK6s.filter(x => x !== null);
      if (valid.length < 8) continue;
      const medV = medianSorted([...valid].sort((a, b) => a - b));
      const madV = medianSorted(valid.map(x => Math.abs(x - medV)).sort((a, b) => a - b));
      const thresh = Math.max(0.095, medV + 3.5 * 1.4826 * madV);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (CORE_ANC_IDS.has(it.id)) continue;
        if ((it.n ?? 1) > 2) continue;
        if (VERIFIED_ENDEMIC_SINGLETON_RE.test(`${it.rawKey} ${it.region}`)) continue;
        if (dK6s[i] !== null && dK6s[i] > thresh + 1e-6) {
          k6AncFlags.push(`${it.id} (${it.rawKey}, ${k}, dK6=${dK6s[i].toFixed(4)} > ${thresh.toFixed(4)})`);
        }
      }
    }
    assert.deepEqual(k6AncFlags, [], `Unquarantined ancient K=6 anomalies: ${k6AncFlags.slice(0, 10).join('; ')}`);

    // Seeded Kriging bullseye probe across all 7 world regions x 4 ancient epochs (28 maps)
    const probeTargetByScope = {
      europe: 'mod_de_ni',
      mena: 'mod_lebanese',
      south_asia: 'mod_punjabi',
      east_asia: 'mod_han',
      southeast_asia: 'mod_vietnamese',
      sub_saharan_africa: 'mod_luhya',
      americas: 'mod_quechua',
    };
    const coreById = new Map(datasets.MODERN_POPULATIONS.map(m => [m.id, m]));
    let mapsProbed = 0;
    const spikes = [];
    for (const scope of REGIONAL_SCOPES) {
      const shard = await corpusShards.loadRegionShard(scope);
      const region = worldScopes.getWorldScope(scope).defaultRegion;
      const target = coreById.get(probeTargetByScope[scope]).coords;
      for (const epoch of ANCIENT_EPOCHS) {
        const grid = kriging.computeEpochKrigingHeatmap(target, epoch, region, 0.15, {
          worldScope: scope,
          extraAncient: shard.ancientCohorts,
          gridSize: { cols: 32, rows: 22 },
        });
        mapsProbed++;
        assert.ok(grid.anchors.length > 0 && Number.isFinite(grid.minDist), `${scope}/${epoch} Kriging empty`);
        const { cols, rows, landMask, values } = grid;
        for (let r = 1; r < rows - 1; r++) {
          for (let c = 1; c < cols - 1; c++) {
            const idx = r * cols + c;
            if (!landMask[idx]) continue;
            const v = values[idx];
            assert.ok(Number.isFinite(v), `${scope}/${epoch} non-finite Kriging cell (${r},${c})`);
            const nbrVals = [];
            for (let dr = -1; dr <= 1; dr++) {
              for (let dc = -1; dc <= 1; dc++) {
                if (dr === 0 && dc === 0) continue;
                const nIdx = (r + dr) * cols + (c + dc);
                if (landMask[nIdx] && Number.isFinite(values[nIdx])) nbrVals.push(values[nIdx]);
              }
            }
            if (nbrVals.length >= 6) {
              const nbrMed = medianSorted(nbrVals.sort((a, b) => a - b));
              if (Math.abs(v - nbrMed) > 0.18) {
                spikes.push(`${scope}/${epoch} (${r},${c}) v=${v.toFixed(3)} nbrMed=${nbrMed.toFixed(3)}`);
              }
            }
          }
        }
      }
    }
    assert.equal(mapsProbed, 28, 'Must probe all 7 world regions x 4 ancient epochs');
    assert.deepEqual(spikes, [], `Found Kriging single-cell bullseye spikes: ${spikes.slice(0, 10).join('; ')}`);
  });

  it('Assertion 6: enforces zero taxonomy cross-region misplacements (Xinjiang/Xiajiadian, Medieval East Slavic Steppe, Mongol_Bijie, Tibeto-Burman/SSA)', () => {
    const xjXia = ALL_ANCIENT.filter(
      c => c.subgroup === 'Lower Xiajiadian & Northeast China' && c.lon < 95,
    );
    assert.equal(xjXia.length, 0, `Found ${xjXia.length} Xinjiang (lon < 95) cohorts under Lower Xiajiadian`);

    const medEastSlav = ALL_ANCIENT.filter(c => c.subgroup === 'Medieval East Slavic');
    assert.ok(medEastSlav.length >= 10);
    const mesMean = new Array(25).fill(0);
    for (const c of medEastSlav) {
      for (let k = 0; k < 25; k++) mesMean[k] += c.coords[k] / medEastSlav.length;
    }
    const steppeInMes = medEastSlav.filter(c => euclidean25(c.coords, mesMean) > 0.2);
    assert.equal(
      steppeInMes.length,
      0,
      `Found Steppe/Siberian cohorts in Medieval East Slavic: ${steppeInMes.map(c => c.rawKey).join(', ')}`,
    );

    const ssaBad = ALL_MODERN.filter(
      m => worldScopes.inferModernWorldScope(m) === 'sub_saharan_africa' && /\b(?:manipuri|tibetan|burmese|naga|mizo|kom)\b/i.test(m.rawKey),
    );
    assert.equal(ssaBad.length, 0, `Found Tibeto-Burman cohorts under Sub-Saharan Africa: ${ssaBad.map(m => m.rawKey).join(', ')}`);

    const mongolBijie = ALL_MODERN.filter(m => /^mongol_(?:guizhou_)?bijie/i.test(m.rawKey));
    assert.ok(mongolBijie.length >= 1, 'Expected Mongol_Bijie cohort in East Asia');
    for (const m of mongolBijie) {
      assert.equal(m.country, 'China', `${m.id} must be in China`);
      assert.ok(m.lat < 35 && m.lon > 100, `${m.id} must sit in Guizhou, China (got ${m.lat}, ${m.lon})`);
    }
  });

  it('Assertion 7: enforces zero UTF-8/Latin-1 mojibake, valid land geocoding, and zero Cher-centroid pileups on relocated French sites', () => {
    const mojibakeHits = [];
    for (const rec of [...ALL_MODERN, ...ALL_ANCIENT]) {
      const hay = `${rec.id} ${rec.rawKey} ${rec.display} ${rec.country ?? rec.region}`;
      if (
        hay.includes('\uFFFD') ||
        /[\x80-\x9F]/.test(hay) ||
        /Bourgogne[-_ ]Franche[-_ ]Compt(?![eE\u00e9\u00c9])/i.test(hay)
      ) {
        mojibakeHits.push(hay);
      }
      assert.ok(
        Number.isFinite(rec.lat) && Number.isFinite(rec.lon) && rec.lat >= -60 && rec.lat <= 78 && rec.lon >= -180 && rec.lon <= 180,
        `Invalid coordinates on ${rec.id}: (${rec.lat}, ${rec.lon})`,
      );
      assert.ok(Math.abs(rec.lat) > 1e-6 || Math.abs(rec.lon) > 1e-6, `Null Island (0,0) on ${rec.id}`);
    }
    assert.deepEqual(mojibakeHits, [], `Found mojibake/UTF-8 corruption: ${mojibakeHits.slice(0, 10).join('; ')}`);

    // Zero French ancient cohorts piled onto the generic Cher national centroid (46.5..47.1, 2.2..2.8)
    const cherPileup = ALL_ANCIENT.filter(
      c => c.region === 'France' && c.lat >= 46.5 && c.lat <= 47.1 && c.lon >= 2.2 && c.lon <= 2.8,
    );
    assert.deepEqual(
      cherPileup.map(c => `${c.id} (${c.lat},${c.lon})`),
      [],
      'Named French ancient cohorts must never stack on generic Cher centroid (46.8, 2.5)',
    );

    // Spot-check relocated authentic French site coordinates
    const byId = new Map(ALL_ANCIENT.map(c => [c.id, c]));
    const sarrebourg = byId.get('x_mig_france_late_antiquity_sarrebourg_gallic_prof');
    assert.ok(sarrebourg && sarrebourg.lat > 48.4 && sarrebourg.lon > 6.5, 'Sarrebourg must sit in Moselle');
    const chemere = byId.get('x_mig_france_early_medieval_merovingian_chemere_we');
    assert.ok(chemere && chemere.lon < -1.0, 'Chemere must sit in Loire-Atlantique');
    const parancot = byId.get('x_med_france_high_late_medieval_holy_roman_empire_');
    assert.ok(parancot && parancot.lon > 5.0, 'Parancot must sit in Jura / Bourgogne-Franche-Comte');
    const chausse = byId.get('x_med_france_early_high_medieval_chausse_saint_pie');
    assert.ok(chausse && chausse.lon < 0 && chausse.lat > 47.0, 'Chausse Saint-Pierre must sit in Angers');
    const boucle = byId.get('x_cop_france_mba_aven_de_la_boucle');
    assert.ok(boucle && boucle.lat < 44.5, 'Aven de la Boucle must sit in Gard, Southern France');
    const laclape = byId.get('x_cop_france_mba_la_clape');
    assert.ok(laclape && laclape.lat < 44.0, 'La Clape must sit in Aude, Southern France');

    // Verify Natural Earth land polygons exist cleanly for worldGeo land checks
    const worldPolys = worldGeo.indexPolygons(worldGeo.polygonsForRegion('world'));
    assert.equal(worldGeo.isPointOnLand(5.86, 46.94, worldPolys), true, 'Camp du Chateau Jura must be on land');
    assert.equal(worldGeo.isPointOnLand(-0.55, 47.47, worldPolys), true, 'Angers Maine-et-Loire must be on land');
  });

  it('Assertion 8: verifies measurable Wave 5 growth across all 7 regions, priority epochs, and Central France (m11-5) with zero regional regression', () => {
    const manifest = corpusShards.CORPUS_SHARD_MANIFEST;
    assert.ok(manifest.totalIndividuals >= 66_000, `Expected >= 66,000 individuals, got ${manifest.totalIndividuals}`);

    // Zero world region may regress in total individuals relative to v1.12.1 baseline
    const v1121RegionIndivFloors = {
      europe: 22_745,
      mena: 11_659,
      south_asia: 6_412,
      east_asia: 10_246,
      southeast_asia: 3_671,
      sub_saharan_africa: 4_972,
      americas: 3_661,
    };
    for (const [scope, floor] of Object.entries(v1121RegionIndivFloors)) {
      const actual = manifest.regions[scope].totalIndividuals;
      assert.ok(actual >= floor, `World region ${scope} regressed: ${actual} < v1.12.1 floor ${floor}`);
    }

    // Priority starved corridor individual floors
    const sumInd = (scope, epoch) => {
      if (epoch === 'modern') {
        return ALL_MODERN.filter(m => worldScopes.inferModernWorldScope(m) === scope).reduce((a, x) => a + (x.n ?? 1), 0);
      }
      return ALL_ANCIENT.filter(
        c => worldScopes.inferAncientWorldScope(c) === scope && solver.cohortMatchesEpoch(c, epoch),
      ).reduce((a, x) => a + x.n, 0);
    };
    assert.ok(sumInd('europe', 'copper_bronze') >= 4_850);
    assert.ok(sumInd('europe', 'modern') >= 8_500);
    assert.ok(sumInd('mena', 'copper_bronze') >= 920);
    assert.ok(sumInd('mena', 'modern') >= 10_150);
    assert.ok(sumInd('east_asia', 'copper_bronze') >= 1_500);
    assert.ok(sumInd('east_asia', 'migration') >= 350);
    assert.ok(sumInd('east_asia', 'medieval') >= 460);
    assert.ok(sumInd('sub_saharan_africa', 'copper_bronze') >= 40);
    assert.ok(sumInd('americas', 'migration') >= 190);
    assert.ok(sumInd('americas', 'medieval') >= 1_250);

    // Central France (m11-5: 45.0 <= lat < 48.95) & All-France growth after fixing Cher centroid pileups
    const cfInd = ep => {
      if (ep === 'modern') {
        return ALL_MODERN.filter(m => m.country === 'France' && m.lat >= 45.0 && m.lat < 48.95).reduce(
          (a, x) => a + (x.n ?? 1),
          0,
        );
      }
      return ALL_ANCIENT.filter(
        c => c.region === 'France' && c.lat >= 45.0 && c.lat < 48.95 && solver.cohortMatchesEpoch(c, ep),
      ).reduce((a, x) => a + x.n, 0);
    };
    assert.ok(cfInd('copper_bronze') >= 42, `Central France CB indivs=${cfInd('copper_bronze')}`);
    assert.ok(cfInd('iron_age') >= 145, `Central France IA indivs=${cfInd('iron_age')}`);
    assert.ok(cfInd('migration') >= 30, `Central France Migration indivs=${cfInd('migration')}`);
    assert.ok(cfInd('medieval') >= 7, `Central France Medieval indivs=${cfInd('medieval')}`);
    assert.ok(cfInd('modern') >= 390, `Central France Modern indivs=${cfInd('modern')}`);
  });

  it('Assertion 9: enforces Gate 6 static deploy byte budgets (datasets.js <= 140 KiB, 14 leaf shards <= 900 KiB raw / <= 700 KiB gz, max leaf <= 150 KiB)', () => {
    const datasetsBytes = readFileSync(path.join(DIST_DIR, 'datasets.js')).length;
    assert.ok(datasetsBytes <= 140 * 1024, `dist/datasets.js ${datasetsBytes} B > 140 KiB raw-DEFLATE cap`);

    let leafRawTotal = 0;
    let leafGzTotal = 0;
    let maxLeaf = 0;
    for (const file of LEAF_SHARD_FILES) {
      const buf = readFileSync(path.join(DIST_DIR, file));
      const gz = gzipSync(buf, { level: 9 }).length;
      leafRawTotal += buf.length;
      leafGzTotal += gz;
      if (buf.length > maxLeaf) maxLeaf = buf.length;
      assert.ok(buf.length <= 150 * 1024, `dist/${file} ${buf.length} B > 150 KiB cap`);
      assert.ok(buf.length < 200_000, `dist/${file} ${buf.length} B >= 200 KB tightened leaf cap`);
    }
    assert.ok(leafRawTotal <= 900 * 1024, `14 leaf shards raw total ${leafRawTotal} B > 900 KiB cap`);
    assert.ok(leafGzTotal <= 700 * 1024, `14 leaf shards gz total ${leafGzTotal} B > 700 KiB cap`);
  });
});
