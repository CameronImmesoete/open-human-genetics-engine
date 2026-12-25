/** The shipped map averages: decoding, integrity, and the link to the burials they stand for. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { averagesOf, toRows } from '../scripts/build-m89-map-averages.mjs';
import { readLedger } from '../scripts/m89-archive-reconcile.mjs';
import { mapAverageProblems, staleAverages } from '../scripts/m89-map-gate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const imp = f => import(pathToFileURL(path.join(ROOT, 'dist', f)).href);
const coords = x => Array.from({ length: 25 }, (_, d) => Number((x + d / 100).toFixed(4)));
const pin = (groupId, x) => ({ groupId, n: 1, epoch: 'medieval', coords: coords(x) });

describe('map averages gate', () => {
  const pins = [pin('a1', 0.01), pin('a2', 0.02), pin('a3', 0.03), pin('b1', 0.05)];
  const labels = ['a1', 'a2', 'a3'];
  const average = over => ({ site: 'Dover', dateMeanCe: 900, epoch: 'medieval', n: 3, members: labels, coords: coords(0.02), ...over });

  it('accepts a mean of its burials and names every kind of error', () => {
    assert.deepEqual(mapAverageProblems([average()], pins), []);
    const cases = [
      [[average({ coords: coords(0.021) })], /not the mean/],
      [[average({ members: ['a1', 'a2', 'x9'] })], /x9 is not a calibrated burial/],
      [[average({ n: 4 })], /3 burials listed for n = 4/],
      [[average(), average({ site: 'Deal' })], /a1 is in two averages/],
    ];
    for (const [layer, expected] of cases) assert.match(mapAverageProblems(layer, pins).join('; '), expected);
    const pool = { ...pin('a3', 0.03), n: 5 };
    assert.match(mapAverageProblems([average()], [...pins.filter(p => p.groupId !== 'a3'), pool]).join('; '), /a3 is not a calibrated burial/, 'a group of people is no burial');
  });
});

describe('shipped map averages', () => {
  let M;
  let bytes;
  before(async () => {
    M = await imp('m89MapAverages.js');
    bytes = new Uint8Array(readFileSync(path.join(ROOT, 'shards', ...M.M89_MAP_AVERAGES_PATH.split('/'))));
  });

  it('decodes to frozen averages of at least three people with a study and a place', () => {
    const layer = M.decodeM89MapAverages(bytes);
    assert.ok(layer.length > 700 && Object.isFrozen(layer) && Object.isFrozen(layer[0].coords));
    for (const a of layer) {
      assert.ok(a.n >= 3 && a.members.length === a.n && a.dois.length > 0 && a.epoch && a.worldScope && a.country, a.id);
      assert.ok(Math.abs(a.lat) <= 90 && Math.abs(a.lon) <= 180 && a.cal14cMinCe <= a.dateMeanCe && a.dateMeanCe <= a.cal14cMaxCe, `${a.id} ${a.site}`);
    }
  });

  it('refuses a damaged file', () => {
    const damaged = bytes.slice();
    damaged[100] ^= 1;
    assert.throws(() => M.decodeM89MapAverages(damaged), /SHA-256/);
    assert.throws(() => M.decodeM89MapAverages(bytes.slice(1)), RangeError);
  });

  it('follows from the burials the corpus ships', async () => {
    const { M89_SHARD_MANIFEST } = await imp('m89Manifest.js');
    const loader = await imp('m89Loader.js');
    const read = p => new Uint8Array(readFileSync(path.join(ROOT, 'shards', 'm89', ...p.split('/'))));
    const dict = loader.decodeM89SharedDictBytes(read('shared-dict.ohge'));
    const rows = M89_SHARD_MANIFEST.shards.filter(e => e.epoch !== 'modern').flatMap(e => loader.decodeM89ShardBytes(e.shardPath, read(e.shardPath), dict).pooledRows);
    const layer = M.decodeM89MapAverages(bytes);
    assert.deepEqual(mapAverageProblems(layer, rows), []);
    const rebuilt = toRows(averagesOf(rows, readLedger()).averages.filter(a => a.status === 'map'));
    assert.deepEqual(staleAverages(layer, rebuilt), [], 'a rebuild gives the same averages');
    for (const change of [{ lat: layer[0].lat + 0.01 }, { dateMeanCe: 1 }, { country: 'Elsewhere' }, { dois: [] }, { cal14cMinCe: -9999 }]) {
      assert.equal(staleAverages([{ ...layer[0], ...change }, ...layer.slice(1)], rebuilt).length, 1, Object.keys(change)[0]);
    }
    assert.match(staleAverages([], rebuilt)[0], /0 averages shipped/);
  });
});
