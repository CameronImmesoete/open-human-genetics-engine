/**
 * Lazy CLI and MCP provenance envelope I/O helper (`bin/provenance-io.mjs`).
 * Delegates pure validation/envelope generation to lazy `dist/provenance.js` and
 * enforces path-jail containment via `bin/path-jail.mjs`.
 */

import { closeSync, constants as fsConstants, fstatSync, ftruncateSync, lstatSync, mkdirSync, openSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PATH_OUTSIDE_ALLOWED_ROOT, PathJailError, getEffectiveAllowedRoot, isPathWithinRoot, resolveCanonicalRoot, resolveWithNearestNativeAncestor } from './path-jail.mjs';
import { loadProvenanceModule } from './shard-loader.mjs';

const MCP_PROV_PROPS = Object.freeze({
  includeProvenance: Object.freeze({ type: 'boolean', description: 'When true, attach deterministic W3C PROV-DM JSON-LD (prov.jsonld) and RO-Crate 1.1 (ro-crate-metadata.json) reproducibility envelopes under _provenance.' }),
  provenanceFormat: Object.freeze({ type: 'string', enum: ['both', 'prov', 'rocrate'], description: 'Optional provenance envelope format when includeProvenance is true (default: "both").' }),
  provenanceTimestamp: Object.freeze({ type: 'string', description: 'Optional RFC 3339 UTC timestamp (YYYY-MM-DDTHH:MM:SSZ) when includeProvenance is true; omit for deterministic epoch timestamp.' }),
});

export function attachProvenanceSchema(toolDef) {
  const schema = toolDef.inputSchema ?? { type: 'object', additionalProperties: false, properties: {} };
  return Object.freeze({ ...toolDef, inputSchema: Object.freeze({ ...schema, properties: Object.freeze({ ...(schema.properties ?? {}), ...MCP_PROV_PROPS }) }) });
}

export async function extractMcpProvenanceOptions(args) {
  if (args.includeProvenance === undefined && args.provenanceFormat === undefined && args.provenanceTimestamp === undefined) {
    return { includeProvenance: false, format: 'both', generatedAtUtc: undefined, cleanArgs: args };
  }
  const prov = await loadProvenanceModule();
  return prov.extractMcpProvenanceOptions(args);
}

export async function attachMcpProvenanceEnvelope(toolResult, toolName, cleanArgs, provOpts) {
  const prov = await loadProvenanceModule();
  const envelope = prov.buildProvenanceEnvelope({ surface: 'mcp', operation: toolName, parameters: cleanArgs, outputPayload: toolResult, generatedAtUtc: provOpts.generatedAtUtc, format: provOpts.format });
  return toolResult && typeof toolResult === 'object' && !Array.isArray(toolResult) ? { ...toolResult, _provenance: envelope } : { result: toolResult, _provenance: envelope };
}

export async function validateCliProvenanceFlags(flags, CliErrorClass) {
  if (flags['prov-out'] === undefined && flags['prov-format'] === undefined && flags['prov-timestamp'] === undefined) return null;
  const prov = await loadProvenanceModule();
  try { return prov.parseCliProvenanceFlags(flags); } catch (err) { throw new CliErrorClass(err instanceof Error ? err.message : String(err), 'INVALID_ARGUMENT'); }
}

function resolveCanonicalWriteDir(rawTargetDir, allowedRootOptions) {
  const rootCfg = getEffectiveAllowedRoot(allowedRootOptions);
  const canonicalRoot = rootCfg.active ? resolveCanonicalRoot(rootCfg.rawRoot) : null;
  const resolved = path.resolve(rawTargetDir);
  if (process.platform === 'win32' && !isPathWithinRoot(resolved, path.parse(resolved).root)) {
    throw new PathJailError('Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: invalid device or alternate stream path for --prov-out.', PATH_OUTSIDE_ALLOWED_ROOT);
  }
  try { if (lstatSync(resolved).isSymbolicLink()) throw new PathJailError('Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: symlinks are forbidden for --prov-out.', PATH_OUTSIDE_ALLOWED_ROOT); } catch (err) { if (err instanceof PathJailError) throw err; }
  const candidate = resolveWithNearestNativeAncestor(resolved);
  if (!candidate || (canonicalRoot !== null && !isPathWithinRoot(candidate, canonicalRoot))) {
    throw new PathJailError('Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: --prov-out is outside the allowed root directory.', PATH_OUTSIDE_ALLOWED_ROOT);
  }
  mkdirSync(candidate, { recursive: true });
  const finalDir = realpathSync.native(candidate);
  if (!statSync(finalDir).isDirectory()) throw new PathJailError('--prov-out directory target is not a directory.', 'INVALID_PATH');
  if (canonicalRoot !== null && !isPathWithinRoot(finalDir, canonicalRoot)) {
    throw new PathJailError('Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: --prov-out resolved outside the allowed root directory.', PATH_OUTSIDE_ALLOWED_ROOT);
  }
  return { finalDir, canonicalRoot };
}

function writeCanonicalJsonNoFollow(filePath, canonicalText, boundaryRoot) {
  if ((process.platform === 'win32' && path.basename(filePath).includes(':')) || !isPathWithinRoot(filePath, boundaryRoot)) {
    throw new PathJailError('Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: invalid provenance output file path.', PATH_OUTSIDE_ALLOWED_ROOT);
  }
  try { if (lstatSync(filePath).isSymbolicLink()) throw new PathJailError('Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: refusing to write through a symlink.', PATH_OUTSIDE_ALLOWED_ROOT); } catch (err) { if (err instanceof PathJailError) throw err; }
  let fd;
  try { fd = openSync(filePath, fsConstants.O_WRONLY | fsConstants.O_CREAT | (fsConstants.O_NOFOLLOW ?? 0), 0o644); } catch (err) {
    if (err && typeof err === 'object' && err.code === 'ELOOP') throw new PathJailError('Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: refusing to write through a symlink.', PATH_OUTSIDE_ALLOWED_ROOT);
    throw new PathJailError('Failed to open provenance output file safely.', 'PROVENANCE_ERROR');
  }
  try {
    if (!fstatSync(fd).isFile()) throw new PathJailError('Provenance output target is not a regular file.', 'INVALID_PATH');
    if (!isPathWithinRoot(realpathSync.native(filePath), boundaryRoot)) throw new PathJailError('Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: output file escaped allowed root.', PATH_OUTSIDE_ALLOWED_ROOT);
    ftruncateSync(fd, 0);
    writeFileSync(fd, canonicalText, 'utf8');
  } finally { closeSync(fd); }
}

export async function writeCliProvenanceArtifacts(provCfg, flags, command, outputData, CliErrorClass) {
  try {
    const prov = await loadProvenanceModule();
    const envelope = prov.buildProvenanceEnvelope({ surface: 'cli', operation: command, parameters: flags, outputPayload: outputData, generatedAtUtc: provCfg.generatedAtUtc, format: provCfg.format });
    const allowedRootOpts = { allowedRoot: typeof flags['allowed-root'] === 'string' ? flags['allowed-root'] : undefined, explicitAllowedRoot: Object.prototype.hasOwnProperty.call(flags, 'allowed-root') };
    const writtenFiles = [];
    if (provCfg.format !== 'both' && /\.(?:jsonld|json)$/i.test(provCfg.rawOut)) {
      const baseName = path.basename(provCfg.rawOut);
      if (process.platform === 'win32' && baseName.includes(':')) {
        throw new PathJailError('Access denied [PATH_OUTSIDE_ALLOWED_ROOT]: alternate data streams are forbidden for --prov-out.', PATH_OUTSIDE_ALLOWED_ROOT);
      }
      const { finalDir, canonicalRoot } = resolveCanonicalWriteDir(path.dirname(provCfg.rawOut), allowedRootOpts);
      const filePath = path.join(finalDir, baseName);
      const doc = provCfg.format === 'prov' ? envelope.provJsonLd : envelope.roCrateMetadata;
      writeCanonicalJsonNoFollow(filePath, prov.canonicalizeJson(doc), canonicalRoot ?? finalDir);
      writtenFiles.push(baseName);
    } else {
      const { finalDir, canonicalRoot } = resolveCanonicalWriteDir(provCfg.rawOut, allowedRootOpts);
      const boundary = canonicalRoot ?? finalDir;
      if (envelope.provJsonLd) { writeCanonicalJsonNoFollow(path.join(finalDir, 'prov.jsonld'), prov.canonicalizeJson(envelope.provJsonLd), boundary); writtenFiles.push('prov.jsonld'); }
      if (envelope.roCrateMetadata) { writeCanonicalJsonNoFollow(path.join(finalDir, 'ro-crate-metadata.json'), prov.canonicalizeJson(envelope.roCrateMetadata), boundary); writtenFiles.push('ro-crate-metadata.json'); }
    }
    return { runId: envelope.runId, inputSha256: envelope.inputSha256, outputSha256: envelope.outputSha256, provJsonLdSha256: envelope.provJsonLdSha256, roCrateMetadataSha256: envelope.roCrateMetadataSha256, corpusManifestSha256: envelope.corpusManifest.corpusManifestSha256, writtenFiles };
  } catch (err) {
    if (err instanceof PathJailError) throw new CliErrorClass(err.message, err.code);
    if (err instanceof CliErrorClass) throw err;
    throw new CliErrorClass(err instanceof Error ? err.message : String(err), 'PROVENANCE_ERROR');
  }
}
