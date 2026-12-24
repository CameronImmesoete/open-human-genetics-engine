import type { MapEpoch, RegionalWorldScopeId } from './types.js';

/**
 * Lightweight zero-payload registry and dynamic loader for `src/mtdnaBaselines.ts` (`H3-A-09`).
 *
 * Isolates the compiled AADR v66.p1 ancient mtDNA site corpus and modern mtDNA baseline payload
 * (`~90.8 KB` raw / `~67.7 KB` gz) behind dynamic `import('./mtdnaBaselines.js')` so importing
 * `src/index.ts`, `src/mtdna.ts`, or `src/prehistoricAtlas.ts` adds `0 B` of eager mtDNA payload
 * to First-Load JS bundles while preserving full synchronous compatibility once loaded.
 */

export interface AncientMtDnaSiteRecord {
  readonly id: string;
  readonly display: string;
  readonly country: string;
  readonly worldScope: RegionalWorldScopeId;
  readonly epoch: Exclude<MapEpoch, 'modern'>;
  readonly lat: number;
  readonly lon: number;
  readonly n: number;
  readonly dateRange: string;
  readonly citationId: string;
  readonly mtSubcladeShares: Readonly<Record<string, number>>;
}

export interface ModernMtDnaProfileEntry {
  readonly citationId: string;
  readonly shares: Readonly<Record<string, number>>;
}

export interface MtDnaBaselinesProvider {
  readonly getAadrAncientMtDnaSites: () => readonly AncientMtDnaSiteRecord[];
  readonly getCoreModernMtDnaProfile: (popId: string) => ModernMtDnaProfileEntry | undefined;
  readonly getCoreModernMtSubcladeShares: (popId: string) => Readonly<Record<string, number>> | undefined;
}

/** Summary counts of the compiled maternal mtDNA reference corpus. */
export const MTDNA_CORPUS_COUNTS = {
  ancientIndividuals: 10758,
  ancientSites: 1925,
  modernBaselines: 190,
  modernProfiles: 47,
} as const;

let registeredProvider: MtDnaBaselinesProvider | null = null;
let cachedLoadPromise: Promise<MtDnaBaselinesProvider> | null = null;

/** Register a loaded mtDNA baselines provider synchronously (called automatically by `loadMtDnaBaselines`). */
export function registerMtDnaBaselines(provider: MtDnaBaselinesProvider): void {
  registeredProvider = provider;
}

/** Return true once `src/mtdnaBaselines.ts` has been lazily loaded or registered. */
export function isMtDnaBaselinesLoaded(): boolean {
  return registeredProvider !== null;
}

/**
 * Lazily load and register the compiled maternal mtDNA reference baselines (`dist/mtdnaBaselines.js`)
 * via dynamic `import()` with single-flight memoization (`0 B` eager First-Load JS on root entry).
 */
export async function loadMtDnaBaselines(): Promise<MtDnaBaselinesProvider> {
  if (registeredProvider) return registeredProvider;
  if (!cachedLoadPromise) {
    cachedLoadPromise = import('./mtdnaBaselines.js')
      .then(mod => {
        const provider: MtDnaBaselinesProvider = {
          getAadrAncientMtDnaSites: mod.getAadrAncientMtDnaSites,
          getCoreModernMtDnaProfile: mod.getCoreModernMtDnaProfile,
          getCoreModernMtSubcladeShares: mod.getCoreModernMtSubcladeShares,
        };
        registeredProvider = provider;
        return provider;
      })
      .catch(err => {
        cachedLoadPromise = null;
        throw err;
      });
  }
  return cachedLoadPromise;
}

/**
 * Return all compiled AADR v66.p1 PASS ancient mtDNA site records when baselines are loaded,
 * or an empty array before `loadMtDnaBaselines()` / `./mtdna-baselines` has been imported.
 */
export function getAadrAncientMtDnaSites(): readonly AncientMtDnaSiteRecord[] {
  return registeredProvider ? registeredProvider.getAadrAncientMtDnaSites() : [];
}

/** Look up the approximate (not measured) modern mtDNA profile for a core ModernPopulation ID. */
export function getCoreModernMtDnaProfile(popId: string): ModernMtDnaProfileEntry | undefined {
  return registeredProvider ? registeredProvider.getCoreModernMtDnaProfile(popId) : undefined;
}

/** Look up the normalized mtDNA subclade share map for a core ModernPopulation ID. */
export function getCoreModernMtSubcladeShares(
  popId: string,
): Readonly<Record<string, number>> | undefined {
  return registeredProvider ? registeredProvider.getCoreModernMtSubcladeShares(popId) : undefined;
}
