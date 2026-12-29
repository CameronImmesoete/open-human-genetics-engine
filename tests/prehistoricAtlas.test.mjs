import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateRawSync, gzipSync } from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(REPO_ROOT, 'dist');

async function importDist(moduleFile) {
  return import(pathToFileURL(path.join(DIST_DIR, moduleFile)).href);
}

const g25 = await importDist('index.js');
const atlas = await importDist('prehistoricAtlas.js');
const shard = await importDist('prehistoricAtlasShard.js');

const HEX_TO_REL_LUM = hex => {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};

const CONTRAST_RATIO = (a, b) => {
  const l1 = HEX_TO_REL_LUM(a);
  const l2 = HEX_TO_REL_LUM(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  let dLonDeg = lon2 - lon1;
  if (dLonDeg > 180) dLonDeg -= 360;
  else if (dLonDeg < -180) dLonDeg += 360;
  const dLon = toRad(dLonDeg);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function euclidean25(a, b) {
  let s = 0;
  for (let i = 0; i < 25; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

describe('M26-2 (v1.15.0): Prehistoric Atlas Packaging, Lazy Isolation, and Bounded DEFLATE-Bomb Guard', () => {
  it('enforces <= 220 KB raw / <= 160 KB gzipped shard budget and 0 B eager payload on root barrel', async () => {
    const shardRaw = readFileSync(path.join(DIST_DIR, 'prehistoricAtlasShard.js'));
    const shardGz = gzipSync(shardRaw, { level: 9 });
    assert.ok(
      shardRaw.length <= 220 * 1024,
      `dist/prehistoricAtlasShard.js raw ${shardRaw.length} B exceeds 220 KiB ceiling`,
    );
    assert.ok(
      shardGz.length <= 160 * 1024,
      `dist/prehistoricAtlasShard.js gz ${shardGz.length} B exceeds 160 KiB ceiling`,
    );

    // Core barrel exports prehistoric API without statically embedding the shard payload
    assert.equal('PREHISTORIC_ATLAS_PAYLOAD_Z64' in g25, false);
    assert.equal(typeof g25.loadPrehistoricAtlasShard, 'function');
    assert.equal(typeof g25.computeEmpiricalSupportMask, 'function');
    assert.equal(typeof g25.computePrehistoricHorizonTable, 'function');
    assert.equal(typeof g25.computeLineageVectors, 'function');

    // Lazy loader memoizes and matches manifest counts identically
    const loaded1 = await g25.loadPrehistoricAtlasShard();
    const loaded2 = await atlas.loadPrehistoricAtlasShard();
    assert.equal(loaded1, loaded2);
    assert.equal(loaded1.cohorts.length, atlas.PREHISTORIC_ATLAS_MANIFEST.cohortCount);
    assert.equal(loaded1.stats.totalIndividuals, atlas.PREHISTORIC_ATLAS_MANIFEST.totalIndividuals);
    assert.equal(loaded1.stats.yCalledIndividuals, atlas.PREHISTORIC_ATLAS_MANIFEST.yCalledIndividuals);
    assert.equal(loaded1.stats.mtCalledIndividuals, atlas.PREHISTORIC_ATLAS_MANIFEST.mtCalledIndividuals);
    assert.equal(loaded1.stats.uniqueCitationCount, atlas.PREHISTORIC_ATLAS_MANIFEST.uniqueCitationCount);

    // Direct shard decode with custom maxOutputLength succeeds when >= inflatedBytes and fails below
    const customDecoded = shard.getPrehistoricAtlasCohorts(loaded1.stats.inflatedBytes);
    assert.equal(customDecoded.length, loaded1.cohorts.length);
    assert.throws(() => shard.getPrehistoricAtlasCohorts(loaded1.stats.inflatedBytes - 1), RangeError);
  });

  it('rejects DEFLATE bombs, invalid maxOutputLength, corrupt headers, and malformed rows fail-closed', () => {
    // 1 MiB zero-buffer compresses > 900x into < 1.2 KB
    const bomb1MiB = deflateRawSync(Buffer.alloc(1024 * 1024, 0), { level: 9 }).toString('base64');
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(bomb1MiB, 65_536), RangeError);

    // 3 MiB zero-buffer exceeds default 2 MiB PREHISTORIC_ATLAS_MAX_INFLATED_BYTES cap
    const bomb3MiB = deflateRawSync(Buffer.alloc(3 * 1024 * 1024, 0), { level: 9 }).toString('base64');
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(bomb3MiB), RangeError);

    // Invalid maxOutputLength bounds rejected
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(shard.PREHISTORIC_ATLAS_PAYLOAD_Z64, -1), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(shard.PREHISTORIC_ATLAS_PAYLOAD_Z64, Number.NaN), RangeError);
    assert.throws(
      () => atlas.decodePrehistoricAtlasPayload(shard.PREHISTORIC_ATLAS_PAYLOAD_Z64, atlas.PREHISTORIC_ATLAS_MAX_INFLATED_BYTES + 1),
      RangeError,
    );
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(''), RangeError);

    // Corrupt magic and truncated header rejected
    const badMagic = Buffer.alloc(16);
    badMagic.writeUInt32LE(0xdeadbeef, 0);
    assert.throws(
      () => atlas.decodePrehistoricAtlasPayload(deflateRawSync(badMagic, { level: 9 }).toString('base64')),
      RangeError,
    );
    assert.throws(
      () => atlas.decodePrehistoricAtlasPayload(deflateRawSync(Buffer.alloc(8), { level: 9 }).toString('base64')),
      RangeError,
    );

    // Header length mismatch rejected
    const badLen = Buffer.alloc(16);
    badLen.writeUInt32LE(atlas.PREHISTORIC_PAYLOAD_MAGIC, 0);
    badLen.writeUInt32LE(10, 4);
    badLen.writeUInt32LE(0, 8);
    badLen.writeUInt32LE(0, 12);
    assert.throws(
      () => atlas.decodePrehistoricAtlasPayload(deflateRawSync(badLen, { level: 9 }).toString('base64')),
      RangeError,
    );
  });
});

describe('M26-2 (v1.15.0): Six Fine-Grained Prehistoric Slices (5500 to 1000 BCE) and 9 Empirical Accuracy Wins', () => {
  const cohorts = shard.getPrehistoricAtlasCohorts();
  const tables = atlas.computeAllPrehistoricHorizonTables(cohorts);

  it('populates all six slices with strict date bounds, finite G25 vectors, valid citations, and zero pre-settlement islands', () => {
    assert.equal(atlas.PREHISTORIC_SLICE_IDS.length, 6);
    const seenIds = new Set();

    for (const slice of atlas.PREHISTORIC_SLICE_IDS) {
      const meta = atlas.PREHISTORIC_SLICE_META[slice];
      const sliceCohorts = atlas.filterPrehistoricCohorts(cohorts, { slice });
      assert.ok(sliceCohorts.length >= 150, `Expected >= 150 cohorts in ${slice}, got ${sliceCohorts.length}`);
      assert.equal(atlas.isPrehistoricSliceId(slice), true);

      for (const c of sliceCohorts) {
        assert.equal(seenIds.has(c.id), false, `Duplicate prehistoric cohort ID ${c.id}`);
        seenIds.add(c.id);
        assert.ok(
          c.yearMean >= meta.startYearCe && c.yearMean <= meta.endYearCe,
          `${c.id} yearMean ${c.yearMean} outside ${slice} [${meta.startYearCe}, ${meta.endYearCe}]`,
        );
        assert.ok(c.yearP25 <= c.yearP75, `${c.id} yearP25 > yearP75`);
        assert.ok(c.n >= 1);
        assert.equal(c.coords.length, 25);
        for (let k = 0; k < 25; k++) {
          assert.ok(Number.isFinite(c.coords[k]) && Math.abs(c.coords[k]) <= 0.8);
        }
        assert.equal(
          g25.isPreSettlementUninhabitedIsland(c.lon, c.lat, slice),
          false,
          `${c.id} must not sit on pre-settlement uninhabited island in ${slice}`,
        );
        const cit = g25.G25_CITATIONS[c.citationId];
        assert.ok(cit, `Prehistoric cohort ${c.id} references unknown citationId ${c.citationId}`);
        assert.match(cit.doi, /^10\.\d{4,9}\/\S+$/);
      }

      const tbl = tables[slice];
      assert.ok(tbl.rows.length >= 10, `Expected >= 10 horizons in ${slice}, got ${tbl.rows.length}`);
      assert.ok(tbl.sliceTotalIndividuals >= 500);
      assert.ok(tbl.sliceTotalY >= 250);
      assert.ok(tbl.sliceTotalMt >= 450);
      for (const row of tbl.rows) {
        assert.equal(row.g25Centroid.length, 25);
        assert.ok(row.g25Centroid.every(Number.isFinite));
        assert.ok(row.dateIqrYearCe[0] <= row.dateIqrYearCe[1]);
        assert.ok(row.primaryDois.length >= 1);
        for (const stat of [...row.ySubcladeStats, ...row.mtSubcladeStats]) {
          assert.ok(
            CONTRAST_RATIO(stat.color, stat.ink) >= 4.5,
            `WCAG AA contrast failed on clade swatch ${stat.cladeId}: ${stat.color}/${stat.ink}`,
          );
        }
      }
    }
    assert.equal(atlas.isPrehistoricSliceId('modern'), false);
  });

  it('proves all nine empirical archaeogenetic accuracy wins bottom-up from dated genomes', () => {
    const getRow = (slice, hz) => {
      const r = tables[slice].rows.find(x => x.horizonId === hz);
      assert.ok(r, `Missing expected horizon ${hz} in ${slice}`);
      return r;
    };
    const shareOf = (stats, cladeId) => stats.find(s => s.cladeId === cladeId)?.share ?? 0;

    // Win 1: Yamnaya R1b-Z2103 dominance vs Western Bell Beaker R1b-U152 / L51 / L21
    const yamS2 = getRow('S2_late_neolithic_copper', 'yamnaya_steppe_s2');
    const yamS3 = getRow('S3_early_bronze', 'yamnaya_late_catacomb_s3');
    const bbCent = getRow('S3_early_bronze', 'bell_beaker_central_atlantic_s3');
    const bbBrit = getRow('S3_early_bronze', 'bell_beaker_britain_ireland_s3');
    assert.ok(shareOf(yamS2.ySubcladeStats, 'R1b-Z2103') >= 0.4, 'Yamnaya S2 R1b-Z2103 >= 40%');
    assert.ok(shareOf(yamS2.ySubcladeStats, 'R1b-L51') < 0.05, 'Yamnaya S2 R1b-L51 < 5%');
    assert.ok(shareOf(yamS3.ySubcladeStats, 'R1b-Z2103') >= 0.5, 'Yamnaya S3 R1b-Z2103 >= 50%');
    assert.ok(
      shareOf(bbCent.ySubcladeStats, 'R1b-U152') + shareOf(bbCent.ySubcladeStats, 'R1b-L51') + shareOf(bbCent.ySubcladeStats, 'R1b-P312') >= 0.5,
      'Central Bell Beaker R1b-U152/L51/P312 >= 50%',
    );
    assert.ok(shareOf(bbBrit.ySubcladeStats, 'R1b-L21') >= 0.6, 'British/Irish Bell Beaker R1b-L21 >= 60%');

    // Win 2: Chalcolithic Iberia I2a1/G2a (0% R1b) -> Argaric MBA R1b takeover (>= 85%, incl. DF27 & L51)
    const ibChl = getRow('S2_late_neolithic_copper', 'iberia_chalcolithic_s2');
    const ibArg = getRow('S4_middle_bronze', 'iberia_argaric_mba_s4');
    assert.equal(shareOf(ibChl.yMacroStats, 'R1b'), 0, 'Chalcolithic Iberia must have 0% R1b');
    assert.ok(shareOf(ibChl.ySubcladeStats, 'I2a1') >= 0.65, 'Chalcolithic Iberia I2a1 >= 65%');
    assert.ok(shareOf(ibChl.ySubcladeStats, 'G2a') >= 0.1, 'Chalcolithic Iberia G2a >= 10%');
    assert.ok(shareOf(ibArg.yMacroStats, 'R1b') >= 0.85, 'Iberian Argaric MBA R1b >= 85%');
    assert.ok(shareOf(ibArg.ySubcladeStats, 'R1b-DF27') >= 0.1, 'Iberian Argaric R1b-DF27 >= 10%');
    assert.ok(shareOf(ibArg.ySubcladeStats, 'R1b-L51') >= 0.35, 'Iberian Argaric R1b-L51 >= 35%');

    // Win 3: Pre-2800 BCE Scandinavia TRB & Atlantic Megalithic = I2a1 (0% I1) -> Nordic MBA I1 surge
    const trbS2 = getRow('S2_late_neolithic_copper', 'trb_funnelbeaker_s2');
    const megaS2 = getRow('S2_late_neolithic_copper', 'atlantic_megalithic_s2');
    const nordS4 = getRow('S4_middle_bronze', 'nordic_bronze_age_s4');
    assert.ok(shareOf(trbS2.ySubcladeStats, 'I2a1') >= 0.75, 'TRB S2 I2a1 >= 75%');
    assert.equal(shareOf(trbS2.ySubcladeStats, 'I1-M253'), 0, 'TRB S2 I1-M253 must be 0%');
    assert.ok(shareOf(megaS2.ySubcladeStats, 'I2a1') >= 0.75, 'Atlantic Megalithic S2 I2a1 >= 75%');
    assert.equal(shareOf(megaS2.ySubcladeStats, 'I1-M253'), 0, 'Atlantic Megalithic S2 I1-M253 must be 0%');
    for (const preSlice of ['S1_early_neolithic', 'S1b_middle_neolithic', 'S2_late_neolithic_copper']) {
      const scandPre = cohorts.filter(
        c => c.slice === preSlice && ['Sweden', 'Denmark', 'Norway'].includes(c.country) && c.ySubcladeShares,
      );
      for (const sc of scandPre) {
        assert.equal(sc.ySubcladeShares['I1-M253'] ?? 0, 0, `Pre-2800 BCE Scandinavia ${sc.id} must have 0% I1-M253`);
      }
    }
    assert.ok(shareOf(nordS4.ySubcladeStats, 'I1-M253') >= 0.4, 'Nordic MBA S4 I1-M253 >= 40%');

    // Win 4: Zero N1c-Tat in pre-2000 BCE Northern Europe (S1..S3)
    for (const preSlice of ['S1_early_neolithic', 'S1b_middle_neolithic', 'S2_late_neolithic_copper', 'S3_early_bronze']) {
      const nEu = cohorts.filter(
        c => c.slice === preSlice && c.lon >= -10 && c.lon <= 45 && c.lat >= 45 && c.ySubcladeShares,
      );
      for (const c of nEu) {
        assert.equal(c.ySubcladeShares['N1c-Tat'] ?? 0, 0, `Pre-2000 BCE Northern Europe ${c.id} must have 0% N1c-Tat`);
      }
    }

    // Win 5: Early Neolithic LBK = G2a + C1a2 + H2/H* and mtDNA N1a/K/T/H, with 0% E-V13 across pre-1000 BCE Europe
    const lbkS1 = getRow('S1_early_neolithic', 'lbk_linear_pottery');
    assert.ok(shareOf(lbkS1.ySubcladeStats, 'G2a') >= 0.4, 'LBK G2a >= 40%');
    assert.ok(shareOf(lbkS1.ySubcladeStats, 'C1a2') >= 0.15, 'LBK C1a2 >= 15%');
    assert.ok(shareOf(lbkS1.ySubcladeStats, 'H2') + shareOf(lbkS1.ySubcladeStats, 'H*') >= 0.1, 'LBK H2/H* >= 10%');
    assert.ok(shareOf(lbkS1.mtSubcladeStats, 'N1a') >= 0.08, 'LBK mtDNA N1a >= 8%');
    assert.ok(shareOf(lbkS1.mtMacroStats, 'H') >= 0.18, 'LBK mtDNA H >= 18%');
    assert.ok(shareOf(lbkS1.mtMacroStats, 'K') >= 0.15, 'LBK mtDNA K >= 15%');
    assert.ok(shareOf(lbkS1.mtMacroStats, 'T') >= 0.14, 'LBK mtDNA T >= 14%');
    for (const c of cohorts) {
      if (c.worldScope === 'europe' && c.ySubcladeShares) {
        assert.equal(c.ySubcladeShares['E-V13'] ?? 0, 0, `Pre-1000 BCE Europe ${c.id} must have 0% E-V13`);
      }
    }

    // Win 6: Caucasus Maykop / Kura-Araxes = J1/J2a/G2a/L with 0% R1b
    const maykop = getRow('S2_late_neolithic_copper', 'maykop_caucasus_s2');
    assert.equal(shareOf(maykop.yMacroStats, 'R1b'), 0, 'Caucasus Maykop S2 must have 0% R1b');
    assert.ok(
      shareOf(maykop.ySubcladeStats, 'J2a') + shareOf(maykop.ySubcladeStats, 'J1') + shareOf(maykop.ySubcladeStats, 'L') + shareOf(maykop.ySubcladeStats, 'G2a') >= 0.6,
      'Caucasus Maykop S2 dominated by J1/J2a/L/G2a',
    );

    // Win 7: Aegean Minoan/Helladic S3 & Mycenaean S5 = J2a/J1/G2a with 0% E-V13
    const aegS3 = getRow('S3_early_bronze', 'aegean_minoan_helladic_s3');
    const mycS5 = getRow('S5_late_bronze', 'mycenaean_aegean_lba_s5');
    assert.ok(shareOf(aegS3.ySubcladeStats, 'J2a') >= 0.35, 'Aegean S3 J2a >= 35%');
    assert.equal(shareOf(aegS3.ySubcladeStats, 'E-V13'), 0);
    assert.ok(shareOf(mycS5.ySubcladeStats, 'J2a') >= 0.3, 'Mycenaean S5 J2a >= 30%');
    assert.equal(shareOf(mycS5.ySubcladeStats, 'E-V13'), 0);

    // Win 8: Corded Ware carries both R1a-M417 and R1b-L51; GAC carries I2a1 (0% R1a)
    const cwS3 = getRow('S3_early_bronze', 'corded_ware_battle_axe_s3');
    const gacS2 = getRow('S2_late_neolithic_copper', 'globular_amphora_s2');
    assert.ok(shareOf(cwS3.ySubcladeStats, 'R1a-M417') >= 0.35, 'Corded Ware R1a-M417 >= 35%');
    assert.ok(shareOf(cwS3.ySubcladeStats, 'R1b-L51') >= 0.1, 'Corded Ware R1b-L51 >= 10%');
    assert.ok(shareOf(gacS2.ySubcladeStats, 'I2a1') >= 0.6, 'GAC I2a1 >= 60%');
    assert.equal(shareOf(gacS2.yMacroStats, 'R1a'), 0, 'GAC R1a must be 0%');

    // Win 9: BMAC has 0% R1a-Z93 while Sintashta/Andronovo explode in R1a-Z93; Armenia LBA I2a2 + R1b-Z2103
    const bmacS2 = getRow('S2_late_neolithic_copper', 'proto_bmac_turan_s2');
    const bmacS3 = getRow('S3_early_bronze', 'bmac_indus_periphery_s3');
    const sintS4 = getRow('S4_middle_bronze', 'sintashta_petrovka_s4');
    const andrS4 = getRow('S4_middle_bronze', 'andronovo_steppe_s4');
    const armS5 = getRow('S5_late_bronze', 'armenia_lchashen_metsamor_s5');
    assert.equal(shareOf(bmacS2.ySubcladeStats, 'R1a-Z93'), 0, 'Proto-BMAC S2 R1a-Z93 must be 0%');
    assert.equal(shareOf(bmacS3.ySubcladeStats, 'R1a-Z93'), 0, 'BMAC S3 R1a-Z93 must be 0%');
    assert.ok(shareOf(sintS4.ySubcladeStats, 'R1a-Z93') >= 0.5, 'Sintashta S4 R1a-Z93 >= 50%');
    assert.ok(shareOf(andrS4.ySubcladeStats, 'R1a-Z93') >= 0.6, 'Andronovo S4 R1a-Z93 >= 60%');
    assert.ok(shareOf(armS5.ySubcladeStats, 'I2a2') >= 0.35, 'Armenia LBA S5 I2a2 >= 35%');
    assert.ok(shareOf(armS5.ySubcladeStats, 'R1b-Z2103') >= 0.2, 'Armenia LBA S5 R1b-Z2103 >= 20%');

    // Macro rollup utility parity
    const yMac = atlas.rollupPrehistoricYToMacro({ 'R1b-Z2103': 0.5, 'R1b-M269': 0.25, 'I2a2-L699': 0.25 });
    assert.ok(Math.abs(yMac.R1b - 0.75) < 1e-9);
    assert.ok(Math.abs(yMac.I2 - 0.25) < 1e-9);
    const mtMac = atlas.rollupPrehistoricMtToMacro({ N1a: 0.2, U5a: 0.3, H: 0.5 });
    assert.ok(Math.abs(mtMac.N - 0.2) < 1e-9);
    assert.ok(Math.abs(mtMac.U - 0.3) < 1e-9);
    assert.ok(Math.abs(mtMac.H - 0.5) < 1e-9);
  });
});

describe('M26-2 (v1.15.0): Support-Radius Empirical Void Masking and Contact-Zone Grids', () => {
  const cohorts = shard.getPrehistoricAtlasCohorts();

  it('masks Sahara interior, sub-Arctic taiga, and pre-settlement islands cleanly while preserving supported Danube/Steppe corridors', () => {
    const s1 = atlas.filterPrehistoricCohorts(cohorts, { slice: 'S1_early_neolithic' });
    const maskWorld = atlas.computeEmpiricalSupportMask(s1, 'world', 'S1_early_neolithic', { cols: 72, rows: 36 });
    assert.equal(maskWorld.supportScore.length, 72 * 36);
    assert.equal(maskWorld.nearestSampleKm.length, 72 * 36);
    assert.equal(maskWorld.effectiveN.length, 72 * 36);
    assert.equal(maskWorld.voidState.length, 72 * 36);
    assert.equal(maskWorld.alphaSupport.length, 72 * 36);
    assert.ok(maskWorld.supportedLandCells > 100);
    assert.ok(maskWorld.unsampledVoidCells > 200);
    assert.ok(maskWorld.uninhabitedIslandCells >= 4);

    // Point checks: Danube supported, Sahara & Taiga unsampled void, Iceland & New Zealand uninhabited island
    const danube = atlas.evaluateEmpiricalSupportAtPoint(16.5, 48.2, s1, 'S1_early_neolithic', 'world');
    assert.equal(danube.voidState, atlas.SUPPORT_VOID_SUPPORTED);
    assert.equal(danube.alphaSupport, 1);
    assert.ok(danube.nearestSampleKm < 120);
    assert.ok(danube.effectiveN > 20);

    const sahara = atlas.evaluateEmpiricalSupportAtPoint(10.0, 23.0, s1, 'S1_early_neolithic', 'world');
    assert.equal(sahara.voidState, atlas.SUPPORT_VOID_UNSAMPLED);
    assert.equal(sahara.alphaSupport, 0);
    assert.ok(sahara.supportScore < 0.05);

    const taiga = atlas.evaluateEmpiricalSupportAtPoint(110.0, 66.5, s1, 'S1_early_neolithic', 'world');
    assert.equal(taiga.voidState, atlas.SUPPORT_VOID_UNSAMPLED);
    assert.equal(taiga.alphaSupport, 0);

    const iceland = atlas.evaluateEmpiricalSupportAtPoint(-19.0, 64.9, s1, 'S1_early_neolithic', 'world');
    assert.equal(iceland.voidState, atlas.SUPPORT_VOID_UNINHABITED_ISLAND);
    assert.equal(iceland.alphaSupport, 0);
    assert.equal(iceland.nearestSampleKm, Infinity);

    const nz = atlas.evaluateEmpiricalSupportAtPoint(172.0, -42.0, s1, 'S1_early_neolithic', 'world');
    assert.equal(nz.voidState, atlas.SUPPORT_VOID_UNINHABITED_ISLAND);

    // Ridge impedance increases effective distance across the Caucasus crest
    const northCaucasusSite = [{ lon: 43.5, lat: 44.5, n: 5 }];
    const withRidge = atlas.evaluateEmpiricalSupportAtPoint(44.5, 40.5, northCaucasusSite, 'S2_late_neolithic_copper', 'eurasia', {
      enableBarrierImpedance: true,
    });
    const noRidge = atlas.evaluateEmpiricalSupportAtPoint(44.5, 40.5, northCaucasusSite, 'S2_late_neolithic_copper', 'eurasia', {
      enableBarrierImpedance: false,
    });
    assert.ok(
      withRidge.nearestSampleKm >= noRidge.nearestSampleKm + 200,
      `Expected Caucasus ridge impedance (+240 km), got ${withRidge.nearestSampleKm} vs ${noRidge.nearestSampleKm}`,
    );

    // Invalid inputs fail closed
    assert.throws(() => atlas.computeEmpiricalSupportMask(s1, 'europe', 'S1_early_neolithic', { cols: 1, rows: 10 }), RangeError);
    assert.throws(() => atlas.computeEmpiricalSupportMask(s1, 'europe', 'S1_early_neolithic', { sigmaKm: 0 }), RangeError);
    assert.throws(() => atlas.computeEmpiricalSupportMask(s1, 'europe', 'S1_early_neolithic', { minSupport: -0.1 }), RangeError);
    assert.throws(
      () => atlas.resolvePrehistoricRegionBounds({ minLon: 10, maxLon: 5, minLat: 0, maxLat: 10 }),
      RangeError,
    );
  });

  it('computes deterministic support-masked contact-zone grids over Europe and Eurasia with zero NaN cells', () => {
    const euGrid1 = atlas.computePrehistoricContactGrid(cohorts, 'S3_early_bronze', 'europe', { cols: 48, rows: 32 });
    const euGrid2 = atlas.computePrehistoricContactGrid(cohorts, 'S3_early_bronze', 'europe', { cols: 48, rows: 32 });
    assert.deepEqual(euGrid1.primaryHorizonIdx, euGrid2.primaryHorizonIdx);
    assert.deepEqual(euGrid1.secondaryHorizonIdx, euGrid2.secondaryHorizonIdx);
    assert.deepEqual(euGrid1.secondaryWeight, euGrid2.secondaryWeight);
    assert.ok(euGrid1.horizons.length >= 6);
    assert.ok(euGrid1.pureCoreCellCount + euGrid1.contactCellCount > 200);
    assert.equal(euGrid1.supportMask.supportScore.some(Number.isNaN), false);

    const eurasiaGrid = atlas.computePrehistoricContactGrid(cohorts, 'S2_late_neolithic_copper', 'eurasia', {
      cols: 60,
      rows: 36,
    });
    assert.equal(eurasiaGrid.region, 'eurasia');
    assert.deepEqual(eurasiaGrid.bounds, atlas.EURASIA_ATLAS_BOUNDS);
    assert.ok(eurasiaGrid.pureCoreCellCount + eurasiaGrid.contactCellCount > 200);
    assert.ok(eurasiaGrid.contactCellCount > 0, 'Expected genuine empirical contact-zone cells on Eurasia S2');
  });
});

describe('M26-2 (v1.15.0): Deterministic T-1 -> T Empirical Migration Lineage Vectors', () => {
  const cohorts = shard.getPrehistoricAtlasCohorts();

  it('computes deterministic directional vectors across all nine consecutive timeline transitions (S1 -> modern)', async () => {
    await g25.loadMtDnaBaselines();
    const timeline1 = atlas.computeFullTimelineLineageVectors({
      prehistoricCohorts: cohorts,
      region: 'eurasia',
      maxVectorsPerStep: 18,
    });
    const timeline2 = atlas.computeFullTimelineLineageVectors({
      prehistoricCohorts: cohorts,
      region: 'eurasia',
      maxVectorsPerStep: 18,
    });

    assert.equal(timeline1.length, 9);
    for (let i = 0; i < timeline1.length; i++) {
      const step = timeline1[i];
      assert.deepEqual(step.vectors, timeline2[i].vectors, `Non-deterministic vectors at step ${i}`);
      assert.equal(step.fromSlice, atlas.ATLAS_TIMELINE_SLICE_IDS[i]);
      assert.equal(step.toSlice, atlas.ATLAS_TIMELINE_SLICE_IDS[i + 1]);
      assert.ok(step.vectors.length >= 4, `Expected >= 4 vectors for ${step.fromSlice} -> ${step.toSlice}`);
      assert.ok(step.uniqueDois.length >= 1, `Expected DOI citations for ${step.fromSlice} -> ${step.toSlice}`);

      for (const v of step.vectors) {
        assert.ok(v.admixtureShare >= 0.15 && v.admixtureShare <= 1.0001);
        assert.ok(Number.isFinite(v.autosomalDistance) && v.autosomalDistance >= 0);
        assert.equal(v.splinePoints.length, 13);
        assert.ok(Math.abs(v.splinePoints[0][0] - v.sourceCoords[0]) < 0.01);
        assert.ok(Math.abs(v.splinePoints[0][1] - v.sourceCoords[1]) < 0.01);
        assert.ok(Math.abs(v.splinePoints[12][0] - v.targetCoords[0]) < 0.01);
        assert.ok(Math.abs(v.splinePoints[12][1] - v.targetCoords[1]) < 0.01);
        assert.ok(v.supportingSampleCount >= 2);
        assert.ok(v.yTurnover >= 0 && v.yTurnover <= 1);
        assert.ok(v.mtTurnover >= 0 && v.mtTurnover <= 1);
        if (v.yShiftPValue !== null) {
          assert.ok(v.yShiftPValue >= 0 && v.yShiftPValue <= 1);
        }
        assert.equal(
          g25.crossesBiogeographicBarrier(v.sourceCoords[0], v.sourceCoords[1], v.targetCoords[0], v.targetCoords[1], 'world'),
          false,
          `Vector ${v.id} must never cross a hard biogeographic ocean barrier`,
        );
      }
    }

    // Landmark empirical pulses discovered strictly bottom-up
    const s2s3 = atlas.computeLineageVectors({
      fromSlice: 'S2_late_neolithic_copper',
      toSlice: 'S3_early_bronze',
      prehistoricCohorts: cohorts,
      region: 'eurasia',
      maxVectors: 30,
    });
    const yamToCw = s2s3.vectors.find(
      v => v.sourceHorizonId === 'yamnaya_steppe_s2' && v.targetHorizonId === 'corded_ware_battle_axe_s3',
    );
    assert.ok(yamToCw && yamToCw.admixtureShare >= 0.5 && yamToCw.sexBiasDirection === 'male_biased');

    const s3s4 = atlas.computeLineageVectors({
      fromSlice: 'S3_early_bronze',
      toSlice: 'S4_middle_bronze',
      prehistoricCohorts: cohorts,
      region: 'eurasia',
      maxVectors: 30,
    });
    const fatToAndr = s3s4.vectors.find(
      v => v.sourceHorizonId === 'fatyanovo_abashevo_s3' && v.targetHorizonId === 'andronovo_steppe_s4',
    );
    assert.ok(
      fatToAndr && fatToAndr.dominantYClade === 'R1a-Z93' && fatToAndr.sexBiasDirection === 'male_biased',
      'Expected Fatyanovo -> Andronovo male-biased R1a-Z93 pulse',
    );
    const bbToArgar = s3s4.vectors.find(
      v => v.sourceHorizonId === 'bell_beaker_central_atlantic_s3' && v.targetHorizonId === 'iberia_argaric_mba_s4',
    );
    assert.ok(
      bbToArgar && bbToArgar.dominantYClade === 'R1b-L51' && bbToArgar.sexBiasDirection === 'male_biased',
      'Expected Bell Beaker -> Iberian Argaric male-biased R1b-L51 pulse',
    );
  });
});

describe('M26-2 (v1.15.0): m35-2 Prehistoric Anomaly Audit and Source Writing Hygiene', () => {
  it('enforces zero banned tags, zero unvetted n <= 2 350 km geographic bullseyes, and clean prose hygiene', () => {
    const cohorts = shard.getPrehistoricAtlasCohorts();
    const bannedTagRe =
      /(?:^|[._\-\s()])(?:sim|scaled_sim|gedmatch|simulated|synthetic|artificial|akbari2026unpublished|unpublished|contam|contaminated|low_res|outlier|questionable|unprovenanced)(?:$|[._\-\s()])/i;
    const endemicAllowRe =
      /\b(?:nuwayrat|mota|rakhigarhi|shum_?laka|chencherere|oakhurst|ballito|kasteelberg|botai|afanasievo|okunevo|yamnaya|bell_?beaker|corded_?ware|trypillia|cucuteni|maykop|kura_?araxes|sintashta|andronovo|bmac|lchashen|lapita)\b/i;

    const badTags = [];
    for (const c of cohorts) {
      if (bannedTagRe.test(`${c.id} ${c.rawKey} ${c.display}`)) badTags.push(c.id);
      let normSq = 0;
      for (let k = 0; k < 25; k++) normSq += c.coords[k] * c.coords[k];
      const norm = Math.sqrt(normSq);
      assert.ok(norm >= 0.1 && norm <= 0.85, `${c.id} norm ${norm} out of bounds`);
    }
    assert.deepEqual(badTags, [], `Found banned QC tags in prehistoric shard: ${badTags.join(', ')}`);

    // Verify 0 unvetted severe n <= 2 geographic bullseyes across all 6 slices x 7 scopes
    const bullseyes = [];
    for (const slice of atlas.PREHISTORIC_SLICE_IDS) {
      const sliceRows = cohorts.filter(c => c.slice === slice);
      const hzCentroids = new Map(
        atlas.computePrehistoricHorizonTable(sliceRows, slice).rows.map(r => [r.horizonId, r.g25Centroid]),
      );
      for (const c of sliceRows) {
        if (c.n > 2 || endemicAllowRe.test(`${c.rawKey} ${c.horizonId}`)) continue;
        const local = sliceRows.filter(
          p => p !== c && p.worldScope === c.worldScope && haversineKm(c.lat, c.lon, p.lat, p.lon) <= 350,
        );
        if (local.length < 2) continue;
        const localMean = new Array(25).fill(0);
        for (const p of local) for (let k = 0; k < 25; k++) localMean[k] += p.coords[k] / local.length;
        const dLocal = euclidean25(c.coords, localMean);
        const hzC = hzCentroids.get(c.horizonId);
        const dOwn = hzC ? euclidean25(c.coords, hzC) : 0;
        if (dLocal >= 0.18 && dOwn >= 0.14) {
          bullseyes.push(`${c.id} (${slice}, dLocal=${dLocal.toFixed(3)}, dOwn=${dOwn.toFixed(3)})`);
        }
      }
    }
    assert.deepEqual(bullseyes, [], `Found unvetted n <= 2 prehistoric bullseyes: ${bullseyes.join(', ')}`);

    // Strict writing style hygiene on new TypeScript modules
    const bannedProseRe =
      /\u2014|\u2013|(?:^|\s)--(?:\s|$)|\b(?:actually|obviously|ensure|ensures|ensured|ensuring|robust|straightforward|comprehensive|delve|delves|delved|delving|foster|fosters|fostered|fostering|facilitate|facilitates|facilitated|facilitating|moreover|furthermore|thus|hence|thereby|whilst|amongst|leverage|leverages|leveraged|leveraging|utilize|utilizes|utilized|utilizing)\b/gi;
    const textChunkRe = /\/\*[\s\S]*?\*\/|\/\/.*|'[^']*'|`[^`]*`|"[^"]*"/g;
    for (const file of ['prehistoricAtlas.ts', 'prehistoricAtlasDecode.ts', 'prehistoricAtlasShard.ts']) {
      const src = readFileSync(path.join(REPO_ROOT, 'src', file), 'utf8');
      const hits = src.match(bannedProseRe) ?? [];
      assert.deepEqual(hits, [], `${file} contains disallowed prose tokens: ${hits.join(', ')}`);
      const chunks = src.match(textChunkRe) ?? [];
      const excl = chunks.filter(c => c.includes('!'));
      assert.deepEqual(excl, [], `${file} contains exclamation mark in comment or string`);
    }
  });

  it('enforces all v1.15.0 adversarial review regressions (harmonized S5->IA Y-DNA, no fake pulse baseline, prototype guards, malformed decoder rows, Alps vertex ridge, cremation dip, continental horizons, 50% contact boundary, and trimmed uniqueDois)', () => {
    const cohorts = shard.getPrehistoricAtlasCohorts();
    const tables = atlas.computeAllPrehistoricHorizonTables(cohorts);

    // CODE-05: Zero cross-continental catch-all horizons mixing Americas with Old World or SSA with South/SE Asia
    for (const slice of atlas.PREHISTORIC_SLICE_IDS) {
      for (const row of tables[slice].rows) {
        const scopes = new Set(row.worldScopes);
        if (scopes.has('americas')) {
          assert.equal(scopes.size, 1, `Horizon ${row.horizonId} in ${slice} must not mix Americas with ${[...scopes].join(',')}`);
        }
        if (scopes.has('sub_saharan_africa')) {
          assert.equal(scopes.size, 1, `Horizon ${row.horizonId} in ${slice} must not mix Sub-Saharan Africa with ${[...scopes].join(',')}`);
        }
      }
    }

    // CODE-01: Cross-boundary S5 -> iron_age harmonizes Y-DNA namespaces (real <= 650 km baseline + synthetic O2/O1b/C2 check)
    const s5IaWorld = atlas.computeLineageVectors({
      fromSlice: 'S5_late_bronze',
      toSlice: 'iron_age',
      prehistoricCohorts: cohorts,
      region: 'world',
      maxVectors: 40,
    });
    const britainToInsular = s5IaWorld.vectors.find(
      v => v.sourceHorizonId === 'atlantic_britain_dutch_lba_s5' && v.targetHorizonId === 'iron_age_europe_insular_celtic',
    );
    assert.ok(britainToInsular, 'Expected Atlantic Britain LBA S5 -> Insular Celtic IA continuity vector');
    assert.equal(britainToInsular.kind, 'continuity');
    assert.ok(britainToInsular.distanceKm <= 650, `Expected <= 650 km local baseline, got ${britainToInsular.distanceKm}`);
    assert.ok(
      britainToInsular.yTurnover > 0 && britainToInsular.yTurnover < 0.5,
      `Expected harmonized Britain->Insular yTurnover in (0, 0.5), got ${britainToInsular.yTurnover}`,
    );
    assert.equal(britainToInsular.dominantYClade, 'R1b-L21');
    // Synthetic <= 200 km East Asian S5 -> iron_age continuity check proving O2/O1b/C2 vs O2-M122/O1b-M268/C2-M217 has 0 turnover
    const synVec = new Array(25).fill(0.01);
    const synS5Cohort = {
      id: 'syn_s5_east_1',
      rawKey: 'Synthetic_S5_East',
      display: 'Synthetic S5 East',
      slice: 'S5_late_bronze',
      worldScope: 'east_asia',
      horizonId: 'syn_s5_east',
      horizonLabel: 'Synthetic S5 East',
      horizonColor: '#0f766e',
      country: 'China',
      citationId: 'aadr_v66',
      n: 20,
      lat: 34.5,
      lon: 113.5,
      yearMean: -1200,
      yearP25: -1300,
      yearP75: -1100,
      dateRange: '1300-1100 BCE',
      coords: synVec,
      yCalled: 20,
      ySubcladeShares: { O2: 0.6, O1b: 0.2, C2: 0.2 },
      mtCalled: 20,
      mtSubcladeShares: { D: 0.5, B: 0.5 },
    };
    const synIaCohort = {
      id: 'syn_ia_east_1',
      rawKey: 'Synthetic_IA_East',
      display: 'Synthetic IA East',
      epoch: 'iron_age',
      worldScope: 'east_asia',
      parentGroup: 'Han Warring States',
      subgroup: 'Han Warring States',
      region: 'China',
      period: 'Iron Age',
      dateRange: '500-200 BCE',
      citationId: 'aadr_v66',
      n: 20,
      lat: 35.0,
      lon: 114.0,
      coords: synVec,
      yHaplogroups: ['O2-M122', 'O1b-M268', 'C2-M217'],
      ySubcladeShares: { 'O2-M122': 0.6, 'O1b-M268': 0.2, 'C2-M217': 0.2 },
      mtHaplogroups: ['D', 'B'],
      mtSubcladeShares: { D: 0.5, B: 0.5 },
      models: ['east_asia_iron_age'],
    };
    const synResult = atlas.computeLineageVectors({
      fromSlice: 'S5_late_bronze',
      toSlice: 'iron_age',
      prehistoricCohorts: [synS5Cohort],
      ancientCohorts: [synIaCohort],
      region: 'world',
      maxVectors: 10,
    });
    assert.equal(synResult.vectors.length, 1);
    assert.equal(synResult.vectors[0].kind, 'continuity');
    assert.ok(synResult.vectors[0].distanceKm <= 200);
    assert.equal(synResult.vectors[0].yTurnover, 0, 'Harmonized O2/O1b/C2 vs O2-M122/O1b-M268/C2-M217 must have 0 turnover');
    assert.equal(synResult.vectors[0].dominantYClade, 'O2');

    // CODE-02 & CODE-10: Pulse vectors never assign declining clades as dominantYClade, and uniqueDois matches trimmed vectors
    for (const step of atlas.computeFullTimelineLineageVectors({
      prehistoricCohorts: cohorts,
      region: 'world',
      maxVectorsPerStep: 12,
    })) {
      const expectedDois = new Set(step.vectors.flatMap(v => v.citationDois));
      assert.deepEqual(step.uniqueDois, [...expectedDois].sort(), `uniqueDois must strictly match trimmed vectors for ${step.fromSlice}->${step.toSlice}`);
      for (const v of step.vectors) {
        if (v.kind === 'pulse_migration' && v.dominantYClade !== null && v.yShiftPValue !== null) {
          assert.ok(
            v.yCladeToShare > v.yCladeFromShare,
            `Pulse vector ${v.id} must only report increasing dominantYClade (${v.yCladeFromShare} -> ${v.yCladeToShare})`,
          );
        }
        // CODE-14: controlPoint longitude strictly wrapped to [-180, 180]
        assert.ok(v.controlPoint[0] >= -180 && v.controlPoint[0] <= 180);
      }
    }

    // CODE-04: Prototype keys fail closed in resolvePrehistoricRegionBounds and decodePrehistoricAtlasPayload
    for (const badKey of ['toString', 'constructor', '__proto__', 'valueOf']) {
      assert.throws(() => atlas.resolvePrehistoricRegionBounds(badKey), RangeError);
    }
    const buildTestEnvelope = (tablesObj, tsvStr, rowCount) => {
      const tb = Buffer.from(typeof tablesObj === 'string' ? tablesObj : JSON.stringify(tablesObj), 'utf8');
      const tsv = Buffer.from(tsvStr, 'utf8');
      const vecs = Buffer.alloc(rowCount * 50);
      const hdr = Buffer.alloc(16);
      hdr.writeUInt32LE(atlas.PREHISTORIC_PAYLOAD_MAGIC, 0);
      hdr.writeUInt32LE(tb.length, 4);
      hdr.writeUInt32LE(tsv.length, 8);
      hdr.writeUInt32LE(rowCount, 12);
      return deflateRawSync(Buffer.concat([hdr, tb, tsv, vecs]), { level: 9 }).toString('base64');
    };
    const validTbl = { hz: ['h0'], hl: ['H0'], hc: ['#0f766e'], c: ['Germany'], ci: ['aadr_v66'], y: [{ G2a: 1 }], mt: [{ H: 1 }] };
    const goodRow = 'id0\tKey0\t0\t0\t0\t0\t0\t2\t50000\t10000\t-5000\t-5100\t-4900\t1\t0\t1\t0';
    assert.equal(atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, goodRow, 1)).length, 1);

    // CODE-04 & CODE-13 & CODE-16: Every malformed decoder table, TSV row, prototype key, and cross-field invariant rejects
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope('not-json', '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope([], '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope({ ...validTbl, hz: 'bad' }, '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope({ ...validTbl, hz: [42] }, '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope({ ...validTbl, hl: [] }, '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope({ ...validTbl, ci: ['__proto__'] }, '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope({ ...validTbl, y: 'bad' }, '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope({ ...validTbl, y: [null] }, '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope({ ...validTbl, y: [{ G2a: 2 }] }, '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope({ ...validTbl, y: [{}] }, '', 0)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope({ ...validTbl, y: [{ G2a: 0.8, R1b: 0.8 }] }, '', 0)), RangeError);
    // Linear two-pointer TSV newline trim resists 100k-newline ReDoS payloads
    const redosPayload = buildTestEnvelope(validTbl, `${'\n'.repeat(100_000)}bad`, 1);
    const tRedos = performance.now();
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(redosPayload), RangeError);
    assert.ok(performance.now() - tRedos < 200, '100k-newline TSV trim must execute in linear time (< 200 ms)');
    assert.throws(
      () => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope('{"hz":["h0"],"hl":["H0"],"hc":["#0f766e"],"c":["Germany"],"ci":["aadr_v66"],"y":[{"__proto__":1}],"mt":[]}', '', 0)),
      RangeError,
    );
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, goodRow, 2)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, 'too\tfew', 1)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, '\tKey0\t0\t0\t0\t0\t0\t1\t50000\t10000\t-5000\t\t\t\t\t\t', 1)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, 'id0\tKey0\t9\t0\t0\t0\t0\t1\t50000\t10000\t-5000\t\t\t\t\t\t', 1)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, 'id0\tKey0\t0\t0\t0\t0\t0\t0\t50000\t10000\t-5000\t\t\t\t\t\t', 1)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, 'id0\tKey0\t0\t0\t0\t0\t0\t1\t95000\t10000\t-5000\t\t\t\t\t\t', 1)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, 'id0\tKey0\t0\t0\t0\t0\t0\t1\t50000\t10000\t-5000\t-4800\t-5100\t\t\t\t', 1)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, 'id0\tKey0\t0\t0\t0\t0\t0\t1\t50000\t10000\t-5000\t\t\t5\t0\t\t', 1)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, 'id0\tKey0\t0\t0\t0\t0\t0\t2\t50000\t10000\t-5000\t\t\t1\t\t\t', 1)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, 'id0\tKey0\t0\t0\t0\t0\t0\t1\t50000\t10000\t-5000\t\t\t\t\t3\t0', 1)), RangeError);
    assert.throws(() => atlas.decodePrehistoricAtlasPayload(buildTestEnvelope(validTbl, 'id0\tKey0\t0\t0\t0\t0\t0\t2\t50000\t10000\t-5000\t\t\t\t\t1\t', 1)), RangeError);

    // CODE-07: NaN / out-of-range guards on evaluateEmpiricalSupportAtPoint, declusterDeg, featherTop, and custom GeoBounds
    assert.throws(() => atlas.resolvePrehistoricRegionBounds(null), RangeError);
    assert.throws(() => atlas.resolvePrehistoricRegionBounds({ minLon: -200, maxLon: 10, minLat: 0, maxLat: 20 }), RangeError);
    assert.throws(() => atlas.resolvePrehistoricRegionBounds({ minLon: 0, maxLon: 10, minLat: -95, maxLat: 20 }), RangeError);
    assert.throws(() => atlas.evaluateEmpiricalSupportAtPoint(Number.NaN, 48, cohorts), RangeError);
    assert.throws(() => atlas.evaluateEmpiricalSupportAtPoint(10, 95, cohorts), RangeError);
    assert.throws(() => atlas.evaluateEmpiricalSupportAtPoint(10, 48, cohorts, 'S1_early_neolithic', 'world', { sigmaKm: 0 }), RangeError);
    assert.throws(() => atlas.evaluateEmpiricalSupportAtPoint(10, 48, cohorts, 'S1_early_neolithic', 'world', { declusterDeg: 0 }), RangeError);
    assert.throws(() => atlas.evaluateEmpiricalSupportAtPoint(10, 48, cohorts, 'S1_early_neolithic', 'world', { declusterDeg: Number.NaN }), RangeError);
    assert.throws(
      () => atlas.computeEmpiricalSupportMask(cohorts, 'europe', 'S1_early_neolithic', { cols: 8, rows: 8, declusterDeg: -1 }),
      RangeError,
    );
    assert.throws(
      () => atlas.computeEmpiricalSupportMask(cohorts, 'europe', 'S1_early_neolithic', { cols: 8, rows: 8, featherTop: Number.NaN }),
      RangeError,
    );
    assert.throws(
      () => atlas.computeEmpiricalSupportMask(cohorts, 'europe', 'S1_early_neolithic', { cols: 8, rows: 8, minSupport: 0.4, featherTop: 0.2 }),
      RangeError,
    );

    // CODE-08: Shared Alps polyline vertex (10.0, 46.6) still triggers +180 km ridge impedance and nearestSampleKm is monotonic
    const alpsVertexRes = atlas.evaluateEmpiricalSupportAtPoint(10.0, 45.0, [{ lon: 10.0, lat: 48.0, n: 5 }], 'S2_late_neolithic_copper', 'eurasia', {
      enableBarrierImpedance: true,
    });
    assert.ok(alpsVertexRes.nearestSampleKm > 500, `Alps vertex crossing must apply +180 km impedance, got ${alpsVertexRes.nearestSampleKm}`);
    const caucFar1 = atlas.evaluateEmpiricalSupportAtPoint(44.5, 40.0, [{ lon: 43.5, lat: 50.0, n: 5 }], 'S2_late_neolithic_copper', 'europe', {
      sigmaKm: 260,
      enableBarrierImpedance: true,
    });
    const caucFar2 = atlas.evaluateEmpiricalSupportAtPoint(44.5, 39.2, [{ lon: 43.5, lat: 50.0, n: 5 }], 'S2_late_neolithic_copper', 'europe', {
      sigmaKm: 260,
      enableBarrierImpedance: true,
    });
    assert.ok(
      caucFar2.nearestSampleKm > caucFar1.nearestSampleKm,
      `nearestSampleKm must stay monotonic past maxCutoffKm (${caucFar1.nearestSampleKm} -> ${caucFar2.nearestSampleKm})`,
    );

    // CODE-13: S5 Urnfield cremation-dip fallback activates cleanly when sparse sites sit in [0.5*minSupport, minSupport)
    const sparseS5 = [{ lon: 14.0, lat: 45.0, n: 1 }];
    const dipEval = atlas.evaluateEmpiricalSupportAtPoint(14.0, 49.5, sparseS5, 'S5_late_bronze', 'europe', {
      sigmaKm: 260,
      minSupport: 0.28,
      enableBarrierImpedance: false,
    });
    assert.equal(dipEval.voidState, atlas.SUPPORT_VOID_CREMATION_DIP);
    assert.equal(dipEval.alphaSupport, 0.22);

    // CODE-15: Macro rollup preserves startsWith clades (Q-M3, L-M20, D1a-M174), basal I*/J*/R1*, and literal Other
    assert.equal(atlas.rollupPrehistoricYCladeToMacro('Other'), 'Other');
    assert.equal(atlas.rollupPrehistoricYCladeToMacro('J*'), 'J*');
    assert.equal(atlas.rollupPrehistoricYCladeToMacro('R1*'), 'R1*');
    assert.equal(atlas.rollupPrehistoricYCladeToMacro('O2-M122'), 'O');
    assert.equal(atlas.rollupPrehistoricYCladeToMacro('O'), 'O');
    assert.equal(atlas.rollupPrehistoricYCladeToMacro('O*'), 'O');
    const macroExtra = atlas.rollupPrehistoricYToMacro({ 'Q-M3': 0.2, 'L-M20': 0.2, 'D1a-M174': 0.2, 'I*': 0.2, Other: 0.2 });
    assert.equal(macroExtra.Q, 0.2);
    assert.equal(macroExtra.L, 0.2);
    assert.equal(macroExtra.D, 0.2);
    assert.equal(macroExtra['I*'], 0.2);
    assert.equal(macroExtra.Other, 0.2);
    assert.equal(macroExtra.O, undefined);
  });

  it('v1.15.1 Cycle 3 hardening (H3-A-10..14): enforces matched-macro sex-bias, zero anachronisms, antimeridian circular mean, live S5 cremation dip, unified interpolator, and fast fused contact grid', async () => {
    await g25.loadMtDnaBaselines();
    const cohorts = shard.getPrehistoricAtlasCohorts();

    // H3-A-10: Matched-macro Y vs mtDNA turnover prevents 3.64x male-bias inflation & blocks Maykop baseline for Yamnaya
    const s3s4 = atlas.computeLineageVectors({
      fromSlice: 'S3_early_bronze',
      toSlice: 'S4_middle_bronze',
      prehistoricCohorts: cohorts,
      region: 'eurasia',
      maxVectors: 0,
    });
    const bbFrance = s3s4.vectors.find(
      v => v.sourceHorizonId === 'bell_beaker_central_atlantic_s3' && v.targetHorizonId === 'atlantic_france_elp_mba_s4',
    );
    assert.ok(bbFrance, 'Expected Bell Beaker -> Atlantic France continuity vector');
    assert.notEqual(bbFrance.sexBiasDirection, 'male_biased');
    assert.ok(bbFrance.sexBiasRatio !== null && bbFrance.sexBiasRatio < 0.75);

    const s2s3 = atlas.computeLineageVectors({
      fromSlice: 'S2_late_neolithic_copper',
      toSlice: 'S3_early_bronze',
      prehistoricCohorts: cohorts,
      region: 'eurasia',
      maxVectors: 0,
    });
    const yamCont = s2s3.vectors.find(
      v => v.sourceHorizonId === 'yamnaya_steppe_s2' && v.targetHorizonId === 'yamnaya_late_catacomb_s3',
    );
    assert.ok(yamCont, 'Expected Yamnaya S2 -> S3 continuity vector');
    assert.equal(yamCont.kind, 'continuity');
    assert.ok(yamCont.yTurnover < 0.35);

    // H3-A-11: Permanent anachronism gate, 0 out-of-IQR yearMean, ETL parity, and forward-only chronology guard
    const { execFileSync } = await import('node:child_process');
    const etlParityOut = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        [
          "import { isAnachronisticForSlice } from './scripts/build-prehistoric-atlas.mjs';",
          "import { getPrehistoricAtlasCohorts } from './dist/prehistoricAtlasShard.js';",
          "const cohorts = getPrehistoricAtlasCohorts();",
          "const bad = cohorts.filter(c => isAnachronisticForSlice(c.slice, c.rawKey)).map(c => c.id);",
          "console.log(JSON.stringify({",
          "  badCount: bad.length,",
          "  romaniaOk: !isAnachronisticForSlice('S1_early_neolithic', 'Romania_N_Boian_I1234'),",
          "  romanBlocked: isAnachronisticForSlice('S1_early_neolithic', 'Italy_Roman_Imperial_R123'),",
          "  lateneBlocked: isAnachronisticForSlice('S1_early_neolithic', 'Croatia_MN_LaTene_I26738'),",
          "  gumelnitaBlocked: isAnachronisticForSlice('S1_early_neolithic', 'Romania_C_Gumelnita_I4089'),",
          "  yamnayaS1bBlocked: isAnachronisticForSlice('S1b_middle_neolithic', 'Russia_Kalmykia_EBA_Yamnaya_I33307'),",
          "  cwS2Blocked: isAnachronisticForSlice('S2_late_neolithic_copper', 'Czechia_EBA_CordedWare_I7282'),",
          "  sintashtaS3Blocked: isAnachronisticForSlice('S3_early_bronze', 'Russia_MLBA_Sintashta_RISE386'),",
          "}));",
        ].join(' '),
      ],
      { cwd: REPO_ROOT, encoding: 'utf8' },
    );
    const etlParity = JSON.parse(etlParityOut.trim());
    assert.deepEqual(etlParity, {
      badCount: 0,
      romaniaOk: true,
      romanBlocked: true,
      lateneBlocked: true,
      gumelnitaBlocked: true,
      yamnayaS1bBlocked: true,
      cwS2Blocked: true,
      sintashtaS3Blocked: true,
    });
    for (const c of cohorts) {
      assert.ok(
        c.yearMean >= c.yearP25 && c.yearMean <= c.yearP75,
        `${c.id} yearMean ${c.yearMean} outside IQR [${c.yearP25}, ${c.yearP75}]`,
      );
      assert.equal(/latene/i.test(c.rawKey), false, `Anachronistic LaTene label in ${c.id}`);
      if (c.slice === 'S1_early_neolithic') {
        assert.equal(/gumelnita/i.test(c.rawKey), false, `Anachronistic Gumelnita in S1: ${c.id}`);
      }
      if (c.slice === 'S1b_middle_neolithic') {
        assert.equal(/yamnaya/i.test(c.rawKey), false, `Anachronistic Yamnaya in S1b: ${c.id}`);
      }
      if (c.slice === 'S2_late_neolithic_copper') {
        assert.equal(/cordedware/i.test(c.rawKey), false, `Anachronistic CordedWare in S2: ${c.id}`);
      }
      if (c.slice === 'S3_early_bronze') {
        assert.equal(/sintashta/i.test(c.rawKey), false, `Anachronistic Sintashta in S3: ${c.id}`);
      }
    }
    assert.throws(
      () =>
        atlas.computeLineageVectors({
          fromSlice: 'S5_late_bronze',
          toSlice: 'S1_early_neolithic',
          prehistoricCohorts: cohorts,
          region: 'eurasia',
        }),
      RangeError,
    );
    assert.throws(
      () =>
        atlas.computeLineageVectors({
          fromSlice: 'S3_early_bronze',
          toSlice: 'S3_early_bronze',
          prehistoricCohorts: cohorts,
          region: 'eurasia',
        }),
      RangeError,
    );

    // H3-A-12: Antimeridian circular mean + wrapped decluster + live S5 cremation dip + micro-island snapping
    const dummyVec = new Array(25).fill(0.05);
    const antiCohorts = [
      { id: 'anti_e', rawKey: 'Bering_E', display: 'Bering E', slice: 'S3_early_bronze', worldScope: 'east_asia', horizonId: 'bering_s3', horizonLabel: 'Beringia', horizonColor: '#1d4ed8', country: 'Russia', citationId: 'allentoft2015', n: 10, lat: 65, lon: 179.7, yearMean: -2400, yearP25: -2500, yearP75: -2300, dateRange: '2500 to 2300 BCE', yCalled: 0, mtCalled: 0, coords: dummyVec },
      { id: 'anti_w', rawKey: 'Bering_W', display: 'Bering W', slice: 'S3_early_bronze', worldScope: 'americas', horizonId: 'bering_s3', horizonLabel: 'Beringia', horizonColor: '#1d4ed8', country: 'United States', citationId: 'allentoft2015', n: 10, lat: 65, lon: -179.7, yearMean: -2400, yearP25: -2500, yearP75: -2300, dateRange: '2500 to 2300 BCE', yCalled: 0, mtCalled: 0, coords: dummyVec },
    ];
    const antiTbl = atlas.computePrehistoricHorizonTable(antiCohorts, 'S3_early_bronze', { region: 'world' });
    assert.ok(Math.abs(antiTbl.rows[0].centroidLon) >= 179.5);
    const antiMask = atlas.computeEmpiricalSupportMask(antiCohorts, 'world', 'S3_early_bronze');
    assert.equal(antiMask.declusteredAnchorCount, 1);

    const s5Mask = atlas.computeEmpiricalSupportMask(
      cohorts.filter(c => c.slice === 'S5_late_bronze'),
      'europe',
      'S5_late_bronze',
    );
    assert.ok(s5Mask.cremationDipCells > 0, `Expected live S5 cremationDipCells > 0, got ${s5Mask.cremationDipCells}`);

    const worldMask = atlas.computeEmpiricalSupportMask(
      cohorts.filter(c => c.slice === 'S3_early_bronze'),
      'world',
      'S3_early_bronze',
    );
    assert.equal(worldMask.cols, 360);
    assert.equal(worldMask.rows, 180);
    assert.equal(worldMask.sigmaKm, 420);
    assert.ok(worldMask.uninhabitedIslandCells >= 30, `Expected snapped micro-islands on world 360x180, got ${worldMask.uninhabitedIslandCells}`);

    // Isolate world declusterDeg=0.9 (vs prior 1.2): lon 9.3 vs 10.1 stay distinct under 0.9 (bins 10 vs 11) but merge under 1.2 (both bin 8)
    const declusterPair = [
      { ...antiCohorts[0], id: 'dc_a', lat: 48.0, lon: 9.3 },
      { ...antiCohorts[1], id: 'dc_b', lat: 48.0, lon: 10.1 },
    ];
    assert.equal(atlas.computeEmpiricalSupportMask(declusterPair, 'world', 'S3_early_bronze').declusteredAnchorCount, 2);
    assert.equal(atlas.computeEmpiricalSupportMask(declusterPair, 'world', 'S3_early_bronze', { declusterDeg: 1.2 }).declusteredAnchorCount, 1);
    const customPreMask = atlas.computeEmpiricalSupportMask(declusterPair, 'world', 'S3_early_bronze', { cols: 48, rows: 24 });
    assert.equal(customPreMask.cols, 48);
    assert.equal(customPreMask.rows, 24);
    assert.throws(() => atlas.computeEmpiricalSupportMask(declusterPair, 'world', 'S3_early_bronze', { cols: 2048, rows: 2048 }), RangeError);

    // H3-A-13 & H3-A-14: Unified interpolator equivalence across europe/eurasia + fused kernel latency
    const samplePrimary = (grid, lon, lat) => {
      const c = Math.max(0, Math.min(grid.cols - 1, Math.round(((lon - grid.bounds.minLon) / (grid.bounds.maxLon - grid.bounds.minLon)) * (grid.cols - 1))));
      const r = Math.max(0, Math.min(grid.rows - 1, Math.round(((grid.bounds.maxLat - lat) / (grid.bounds.maxLat - grid.bounds.minLat)) * (grid.rows - 1))));
      const p = grid.primaryHorizonIdx[r * grid.cols + c];
      return p >= 0 ? grid.horizons[p].horizonId : 'VOID';
    };
    const euS3 = atlas.computePrehistoricContactGrid(cohorts, 'S3_early_bronze', 'europe');
    assert.equal(euS3.cols, 96);
    assert.equal(euS3.rows, 64);
    const t0 = performance.now();
    const eaS3 = atlas.computePrehistoricContactGrid(cohorts, 'S3_early_bronze', 'eurasia');
    const elapsedMs = performance.now() - t0;
    assert.equal(eaS3.cols, 120);
    assert.equal(eaS3.rows, 72);
    for (const [city, lon, lat] of [['Krakow', 19.94, 50.06], ['Munich', 11.58, 48.14], ['Milan', 9.19, 45.47]]) {
      assert.equal(samplePrimary(euS3, lon, lat), samplePrimary(eaS3, lon, lat), `${city} S3 horizon flipped across europe/eurasia`);
    }
    const underCoverage =
      Boolean(process.env.NODE_V8_COVERAGE) ||
      process.execArgv.some(arg => arg.includes('coverage'));
    const ceilingMs = underCoverage ? 1500 : 180;
    assert.ok(
      elapsedMs < ceilingMs,
      `Expected fused eurasia S3 contact grid < ${ceilingMs} ms, got ${elapsedMs.toFixed(1)} ms`,
    );
  });
});
