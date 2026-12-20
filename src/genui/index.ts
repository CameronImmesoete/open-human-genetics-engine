/**
 * Strictly lazy `./genui` barrel and provider manifest for `open-human-genetics-engine` (`m13-2`).
 *
 * Never re-exported from `src/index.ts` or `src/datasets.ts` (`0 B` eager root First-Load JS).
 * Pure ES2022 TypeScript: zero runtime dependencies, zero DOM/Node/network imports.
 */

import { G25_ENGINE_MANIFEST } from '../manifest.js';
import { GENUI_NODE_TYPES, GENUI_PRECEDENCE, GENUI_SCHEMA_VERSION } from './schema.js';

export * from './schema.js';
export * from './privacy.js';
export * from './validator.js';
export * from './storyboard.js';
export * from './builders.js';
export * from './exporters.js';
export * from './codec.js';

export const OHGE_GENUI_PROVIDER_MANIFEST = Object.freeze({
  providerId: 'open-human-genetics-engine/genui',
  priority: GENUI_PRECEDENCE.ENGINE_NATIVE,
  schemaVersion: GENUI_SCHEMA_VERSION,
  engineVersion: G25_ENGINE_MANIFEST.version,
  supportedNodeTypes: GENUI_NODE_TYPES,
  subpath: './genui',
  license: 'Apache-2.0',
  commercialSafe: true,
} as const);
