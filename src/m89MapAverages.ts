/**
 * Ancient site averages for density maps (`./m89-map-averages`).
 *
 * The M89 atlas keeps single burials off density surfaces. This layer groups them into averages of one
 * place, one narrow period, and one population, and keeps published averages where nothing newer covers
 * a place. It describes people the atlas already counts, so never add its `n` to corpus totals.
 */

import { decodeUtf8Bytes, inflateRaw } from './inflateRaw.js';
import { M89_MAP_AVERAGES_INTEGRITY } from './m89MapAveragesManifest.js';
import { verifyOhgeFileSha256Sync } from './ohgeCrypto.js';
import type { RegionalWorldScopeId } from './types.js';

export type M89MapAverageEpoch = 'prehistoric' | 'copper_bronze' | 'iron_age' | 'migration' | 'medieval' | 'early_modern';

export interface M89MapAverage {
  readonly id: string;
  /** `pins` was averaged from named burials. `carried-over` is a published average that nothing newer covers. */
  readonly origin: 'pins' | 'carried-over';
  readonly epoch: M89MapAverageEpoch;
  readonly worldScope: RegionalWorldScopeId;
  readonly country: string;
  readonly site: string;
  /** Group label of a carried-over average. Averages from pins have none. */
  readonly label: string;
  readonly lat: number;
  readonly lon: number;
  /** Unrelated people behind the average. Weigh small groups less on a surface. */
  readonly n: number;
  readonly dateMeanCe: number;
  readonly cal14cMinCe: number;
  readonly cal14cMaxCe: number;
  readonly dois: readonly string[];
  readonly coords: readonly number[];
}

interface Payload {
  readonly v: number;
  readonly epochs: readonly M89MapAverageEpoch[];
  readonly scopes: readonly RegionalWorldScopeId[];
  readonly dois: readonly string[];
  readonly rows: readonly (readonly [
    0 | 1, number, number, string, string, string, number, number, number, number, number, number,
    readonly number[], readonly number[],
  ])[];
}

const DIMS = 25;

/** Relative path of the layer file under `shards/`. */
export const M89_MAP_AVERAGES_PATH = M89_MAP_AVERAGES_INTEGRITY.path;

/** Verify the SHA-256 digest of the layer file and decode it. Throws `RangeError` on any mismatch. */
export function decodeM89MapAverages(fileBytes: Uint8Array | ArrayBuffer): readonly M89MapAverage[] {
  const bytes = fileBytes instanceof Uint8Array ? fileBytes : new Uint8Array(fileBytes);
  const { bytes: size, sha256, inflatedBytes, rows: expectedRows, vectorScale } = M89_MAP_AVERAGES_INTEGRITY;
  if (bytes.length !== size) throw new RangeError(`M89 map averages byte length ${bytes.length} != manifest ${size}`);
  if (!verifyOhgeFileSha256Sync(bytes, sha256)) throw new RangeError('SHA-256 verification failed for the M89 map averages');
  const payload = JSON.parse(decodeUtf8Bytes(inflateRaw(bytes, inflatedBytes))) as Payload;
  if (payload.v !== 1 || payload.rows.length !== expectedRows) throw new RangeError('M89 map averages disagree with the manifest');
  return Object.freeze(
    payload.rows.map(([origin, epoch, scope, country, site, label, lat, lon, n, year, min, max, dois, coords], i) => {
      if (n < 3 || coords.length !== DIMS) throw new RangeError(`Invalid M89 map average at row ${i}`);
      return Object.freeze({
        id: `map_avg_${i}`,
        origin: origin === 0 ? ('pins' as const) : ('carried-over' as const),
        epoch: payload.epochs[epoch],
        worldScope: payload.scopes[scope],
        country, site, label, lat, lon, n,
        dateMeanCe: year, cal14cMinCe: min, cal14cMaxCe: max,
        dois: Object.freeze(dois.map(d => payload.dois[d])),
        coords: Object.freeze(coords.map(c => c / vectorScale)),
      });
    }),
  );
}
