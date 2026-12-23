/**
 * Archive reconciliation: one published person may back only one corpus individual. The first suite
 * pins each rule on small synthetic ledgers; the second runs the shipped shards against the ledger.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cleanDoi, mergePeople } from '../scripts/build-m89-archive-ledger.mjs';
import { harvestArchivePins } from '../scripts/m89-archive-harvest.mjs';
import {
  AADR_DESCRIPTOR_DOI,
  canonicalId,
  parseLedger,
  readLedger,
  reconcileUntilStable,
  reconcileWithLedger,
} from '../scripts/m89-archive-reconcile.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOI = '10.1000/example';

function person(id, over = {}) {
  return { ids: [id], lat: 51.1, lon: 1.3, date: 600, lo: 500, hi: 700, dois: [DOI], place: 'dover', ...over };
}

function row(groupId, n, over = {}) {
  return {
    groupId, display: groupId, n, effectiveN: n, epoch: 'migration', worldScope: 'europe',
    country: 'United Kingdom', site: 'Dover', lat: 51.1, lon: 1.3, dateMeanCe: 600, cal14cMinCe: 500, cal14cMaxCe: 700,
    primaryDoi: DOI, dois: [DOI], excludeFromKde: n < 3, coords: [], ...over,
  };
}

const people = count => Array.from({ length: count }, (_, i) => person(`buk${String(i + 1).padStart(3, '0')}`));
const summary = out => out.rows.map(r => [r.groupId, r.n]);

describe('archive reconciliation rules', () => {
  it('removes a pool whose people are all pinned, and shrinks one that is partly pinned', () => {
    const pins = [row('England_EMA_buk001', 1), row('England_EMA_buk002', 1)];
    const pool = row('England_Kent_SiteMean', 4, { site: 'United Kingdom' });
    assert.deepEqual(summary(reconcileWithLedger([...pins, pool], people(2))), [
      ['England_EMA_buk001', 1], ['England_EMA_buk002', 1],
    ]);
    const partly = reconcileWithLedger([...pins, row('England_Kent_(n=9)', 9)], people(5));
    assert.deepEqual(summary(partly).at(-1), ['England_Kent_(n=3)', 3]);
    assert.equal(partly.unrepresented.length, 0);
  });

  it('never lets two pools share the same people, and quarantines a pool that falls below three', () => {
    const out = reconcileWithLedger([row('England_A', 4), row('England_B', 4)], people(6));
    assert.deepEqual(summary(out), [['England_A', 4], ['England_B', 2]]);
    assert.equal(out.rows[1].excludeFromKde, true);
    assert.equal(out.rows[1].effectiveN, 2);
  });

  it('keeps one pin per person across CGG spellings, preferring calibrated coordinates', () => {
    assert.equal(canonicalId('CGG_2_107435'), canonicalId('cgg107435'));
    const out = reconcileWithLedger(
      [row('Denmark_IA_cgg_2_107435', 1, { coords: null }), row('Denmark_Roman_IA_cgg107435_ad_2', 1)],
      [person('cgg107435')],
    );
    assert.deepEqual(summary(out), [['Denmark_Roman_IA_cgg107435_ad_2', 1]]);
    assert.equal(out.changes[0].reason, 'same-person');
  });

  it('keeps distinct people whose labels differ only by sample number', () => {
    const out = reconcileWithLedger(
      [row('Albania_Medieval_i13834', 1), row('Albania_Medieval_i13836', 1)],
      [person('i13834'), person('i13836')],
    );
    assert.equal(out.changes.length, 0);
  });

  it('leaves studies outside the archives alone unless a pool and its own pins overlap', () => {
    const outside = { primaryDoi: '10.1000/newer', dois: ['10.1000/newer'], lat: 40, lon: 20 };
    const pins = ['cor_9', 'haras', 'i30906_1240k_b'].map(id => row(`Site_IA_${id}`, 1, outside));
    assert.equal(reconcileWithLedger(pins, people(3)).changes.length, 0);
    const small = reconcileWithLedger([...pins, row('Site_IA', 3, outside)], people(3));
    assert.deepEqual(small.changes.map(c => [c.row.groupId, c.reason]), [['Site_IA', 'named-overlap']]);
    const large = reconcileWithLedger([...pins, row('Site_IA', 9, outside)], people(3));
    assert.deepEqual(summary(large), [['Site_IA', 9]]);
  });

  it('ignores modern rows and settles so that a second pass changes nothing', () => {
    const modern = row('English_Kent', 40, { epoch: 'modern' });
    const rows = [modern, row('England_A_(n=9)', 9), row('England_B', 5), row('England_EMA_buk001', 1)];
    const out = reconcileUntilStable(rows, people(7));
    assert.ok(out.rows.includes(modern));
    assert.equal(out.rows.filter(r => r.epoch !== 'modern').reduce((s, r) => s + r.n, 0), 7);
    assert.equal(reconcileWithLedger(out.rows, people(7)).changes.length, 0);
  });
});

describe('archive ledger and harvest', () => {
  const record = over => ({
    archive: 'aadr', pkg: 'aadr', key: 'aadr:x1', name: 'X001', names: ['x001'], ids: ['x001'], codes: [], lat: 50, lon: 10,
    date: 600, lo: 500, hi: 700, dois: [DOI], country: 'Germany', site: 'Example (Region)', group: 'Germany_EMA', sex: 'M',
    y: '', mt: '', approved: true, rejected: false, ...over,
  });
  const other = over => record({ archive: 'community', pkg: 'study', key: 'study:G12', name: 'G12', names: ['g12'], ids: ['g12'], ...over });

  it('accepts journal DOIs under 10.1101, upgrades known preprints, and rejects the rest', () => {
    assert.equal(cleanDoi('https://doi.org/10.1101/gr.276728.122'), '10.1101/gr.276728.122');
    assert.equal(cleanDoi('10.1101/2025.02.28.640770'), '10.1038/s41586-026-11198-9');
    assert.equal(cleanDoi('10.1101/2024.01.01.123456'), '');
  });

  it('merges one skeleton named differently by two archives only when its code is unambiguous', () => {
    const code = { codes: ['grave12'] };
    assert.equal(mergePeople([record(code), other(code)]).length, 1);
    assert.equal(mergePeople([record(code), other({ ...code, sex: 'F' })]).length, 2);
    const second = other({ ...code, key: 'study:G13', name: 'G13', names: ['g13'], ids: ['g13'] });
    assert.equal(mergePeople([record(code), other(code), second]).length, 3);
  });

  it('harvests only provably new people and reports why the others were refused', () => {
    const corpus = [row('Germany_EMA_zzz999', 1, { country: 'Germany', lat: 52, lon: 11 })];
    const base = { ...record({}), archives: ['aadr'] };
    const cases = {
      kept: base,
      quality: { ...base, ids: ['x002'], approved: false },
      'no-peer-reviewed-study-doi': { ...base, ids: ['x003'], dois: [AADR_DESCRIPTOR_DOI] },
      'no-coordinates': { ...base, ids: ['x004'], lat: 0, lon: 0 },
      'date-span': { ...base, ids: ['x005'], lo: -2000 },
      'label-date-conflict': { ...base, ids: ['x006'], group: 'Germany_Viking', date: -950, lo: -1000, hi: -900 },
      'possible-archive-twin': { ...base, ids: ['x007'], possibleTwin: true },
      'coordinates-far-from-country': { ...base, ids: ['x008'], lat: -30 },
      'no-ancient-date': { ...base, ids: ['x009'], date: 1900, lo: 1890, hi: 1910 },
      'possible-corpus-twin': { ...base, ids: ['x010'], lat: 52, lon: 11 },
    };
    const everyone = Object.values(cases);
    const { pins, rejected } = harvestArchivePins(everyone, corpus, {
      unrepresented: new Set(everyone.map(p => p.ids[0])), pins: new Set(),
    });
    assert.equal(pins.length, 1);
    assert.equal(pins[0].coords, null);
    assert.equal(pins[0].groupId, 'Germany_EMA_x001');
    delete cases.kept;
    assert.deepEqual(rejected, Object.fromEntries(Object.keys(cases).map(k => [k, 1])));
  });
});

describe('shipped M89 corpus against the archives', () => {
  it('needs no reconciliation and never counts a site above its published people', async () => {
    const imp = f => import(pathToFileURL(path.join(ROOT, 'dist', f)).href);
    const { M89_SHARD_MANIFEST } = await imp('m89Manifest.js');
    const loader = await imp('m89Loader.js');
    const read = p => new Uint8Array(readFileSync(path.join(ROOT, 'shards', 'm89', ...p.split('/'))));
    const dict = loader.decodeM89SharedDictBytes(read('shared-dict.ohge'));
    const rows = M89_SHARD_MANIFEST.shards.flatMap(
      e => loader.decodeM89ShardBytes(e.shardPath, read(e.shardPath), dict).pooledRows,
    );
    const ledger = readLedger();
    assert.ok(ledger.length > 19_000, `ledger ${ledger.length}`);
    const { changes } = reconcileWithLedger(rows, ledger);
    assert.deepEqual(changes.map(c => `${c.reason}: ${c.row.groupId}`), []);

    // Dover Buckland was the case that exposed the double count: 180 corpus people for 74 burials.
    const atDover = r => Math.hypot(r.lat - 51.14, r.lon - 1.3) < 0.08;
    const dover = rows.filter(r => r.epoch !== 'modern' && atDover(r)).reduce((s, r) => s + r.n, 0);
    assert.ok(dover <= ledger.filter(atDover).length, `Dover ${dover}`);
  });

  it('fails when a double-counting pool is put back', () => {
    const ledger = parseLedger('# header\r\nbuk001,sk1\t51.1\t1.3\t600\t500\t700\t10.1000/example\tdover\r\n');
    assert.equal(ledger[0].place, 'dover');
    const { changes } = reconcileWithLedger([row('England_EMA_buk001', 1), row('England_Kent_SiteMean', 42)], ledger);
    assert.deepEqual(changes.map(c => [c.from, c.to]), [[42, 0]]);
  });
});
