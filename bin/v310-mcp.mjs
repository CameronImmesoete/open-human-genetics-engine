/**
 * Modular v3.1.0 MCP tool definitions and executor for the 5 strictly lazy G25-free modules:
 * ohge_herv_k_phylogeny, ohge_imputation_bias_lab, ohge_multi_ancestry_finemap,
 * ohge_radiocarbon_reservoir_bayes, and ohge_track_b_procrustes.
 */

export const V310_MCP_TOOLS = Object.freeze([
  {
    name: 'ohge_herv_k_phylogeny',
    description:
      'Query the peer-reviewed 99-provirus HERV-K (HML-2) catalogue (5q11.2 marked unconfirmed), compute JC69/K2P 5-prime/3-prime LTR insertion age with exact 95% Poisson CI, simulate 3-state solo-LTR excision trajectories, and test autosomal (df=3) or X-linked De9 (df=5) 3-state HWE (non-clinical evolutionary paleovirology).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['mode'],
      properties: {
        mode: { type: 'string', enum: ['catalogue', 'age', 'excision', 'hwe'] },
        ltrLengthBp: { type: 'integer' },
        transitions: { type: 'integer' },
        transversions: { type: 'integer' },
        model: { type: 'string', enum: ['jc69', 'k2p'] },
        muPerSitePerYear: { type: 'number' },
        initialEmpty: { type: 'number' },
        initialProvirus: { type: 'number' },
        initialSoloLtr: { type: 'number' },
        excisionRatePerGen: { type: 'number' },
        generations: { type: 'integer' },
        ploidy: { type: 'string', enum: ['autosomal', 'x_linked'] },
        genotypes: { type: 'object' },
        femaleGenotypes: { type: 'object' },
        maleGenotypes: { type: 'object' },
      },
    },
  },
  {
    name: 'ohge_imputation_bias_lab',
    description:
      'Estimate low-coverage ancient DNA (0.05x..4.0x) GLIMPSE2/QUILT2 imputation r2, heterozygosity shrinkage, <20k SNPs/10Mb density cliff, and exact -alpha_pull*f3 reference-attraction vs p_T(1-p_T) pseudo-haploid variance trade-offs (non-clinical aDNA QC).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['mode'],
      properties: {
        mode: { type: 'string', enum: ['evaluate', 'compare', 'curve', 'parse_tsv'] },
        coverageX: { type: 'number' },
        maf: { type: 'number' },
        macroRegion: { type: 'string', enum: ['europe', 'mena', 'south_asia', 'east_asia', 'southeast_asia', 'africa', 'americas'] },
        method: { type: 'string', enum: ['glimpse2', 'quilt2'] },
        snpsPer10Mb: { type: 'number' },
        f3ReferenceOutgroupTarget: { type: 'number' },
        targetAlleleFreq: { type: 'number' },
        tsvText: { type: 'string' },
      },
    },
  },
  {
    name: 'ohge_multi_ancestry_finemap',
    description:
      'Run exact nonsingular Woodbury z_j-form MultiSuSiE IBSS multi-ancestry fine-mapping with CS95 shrinkage and LD 4th-moment breakage diagnostics on strictly non-clinical evolutionary cis-regulatory loci.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['mode'],
      properties: {
        mode: { type: 'string', enum: ['presets', 'preset', 'run'] },
        presetId: { type: 'string', enum: ['OCA2_HERC2', 'SLC24A5', 'EDAR', 'DARC_ACKR1'] },
        input: { type: 'object' },
      },
    },
  },
  {
    name: 'ohge_radiocarbon_reservoir_bayes',
    description:
      'Calibrate uncalibrated 14C BP dates against lazy CC-BY-4.0 IntCal20/Marine20/SHCal20 Holocene curves with Delta R, %Marine, trophic d13C/d15N mixing, sigma_fm uncertainty propagation, multi-modal 68.3%/95.4% HPD intervals, and exact O(k*G) ordered stratigraphic chains.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['mode'],
      properties: {
        mode: { type: 'string', enum: ['calibrate', 'trophic', 'chain'] },
        c14Bp: { type: 'number' },
        c14Sigma: { type: 'number' },
        atmosphericCurve: { type: 'string', enum: ['intcal20', 'shcal20'] },
        marineFraction: { type: 'number' },
        marineFractionSigma: { type: 'number' },
        deltaR: { type: 'number' },
        deltaRSigma: { type: 'number' },
        delta13C: { type: 'number' },
        delta15N: { type: 'number' },
        minCalBp: { type: 'number' },
        maxCalBp: { type: 'number' },
        strata: { type: 'array' },
      },
    },
  },
  {
    name: 'ohge_track_b_procrustes',
    description:
      'Fit pure-TS orthogonal Procrustes alignment and deterministic stratified K-fold cross-validation (Q-11 10-fold CV RMSE < 0.0040 gate) for Open-Basis Track B PCA coordinates strictly labeled basisCode=3 (open_basis_procrustes_pca, never official_g25_25d).',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['mode'],
      properties: {
        mode: { type: 'string', enum: ['info', 'cv'] },
        anchors: { type: 'array' },
        folds: { type: 'integer' },
        allowScaling: { type: 'boolean' },
      },
    },
  },
]);

export const V310_LEGACY_ALIASES = Object.freeze([
  ['g25_herv_k_phylogeny', 'ohge_herv_k_phylogeny'],
  ['g25_imputation_bias_lab', 'ohge_imputation_bias_lab'],
  ['g25_multi_ancestry_finemap', 'ohge_multi_ancestry_finemap'],
  ['g25_radiocarbon_reservoir_bayes', 'ohge_radiocarbon_reservoir_bayes'],
  ['g25_track_b_procrustes', 'ohge_track_b_procrustes'],
]);

const V310_TOOL_NAMES = new Set(V310_MCP_TOOLS.map(t => t.name));

export function isV310Tool(name) {
  return V310_TOOL_NAMES.has(name);
}

const V310_ALLOWED_BY_MODE = Object.freeze({
  ohge_herv_k_phylogeny: {
    catalogue: new Set(['mode']),
    age: new Set(['mode', 'ltrLengthBp', 'transitions', 'transversions', 'model', 'muPerSitePerYear']),
    excision: new Set(['mode', 'initialEmpty', 'initialProvirus', 'initialSoloLtr', 'excisionRatePerGen', 'generations']),
    hwe: new Set(['mode', 'ploidy', 'genotypes', 'femaleGenotypes', 'maleGenotypes']),
  },
  ohge_imputation_bias_lab: {
    evaluate: new Set(['mode', 'coverageX', 'maf', 'macroRegion', 'method', 'snpsPer10Mb', 'f3ReferenceOutgroupTarget', 'targetAlleleFreq']),
    compare: new Set(['mode', 'coverageX', 'maf', 'macroRegion', 'snpsPer10Mb', 'f3ReferenceOutgroupTarget', 'targetAlleleFreq']),
    curve: new Set(['mode', 'macroRegion', 'maf', 'method']),
    parse_tsv: new Set(['mode', 'tsvText']),
  },
  ohge_multi_ancestry_finemap: {
    presets: new Set(['mode']),
    preset: new Set(['mode', 'presetId']),
    run: new Set(['mode', 'input']),
  },
  ohge_radiocarbon_reservoir_bayes: {
    calibrate: new Set(['mode', 'c14Bp', 'c14Sigma', 'atmosphericCurve', 'marineFraction', 'marineFractionSigma', 'deltaR', 'deltaRSigma', 'delta13C', 'delta15N', 'minCalBp', 'maxCalBp']),
    trophic: new Set(['mode', 'delta13C', 'delta15N']),
    chain: new Set(['mode', 'strata']),
  },
  ohge_track_b_procrustes: {
    info: new Set(['mode']),
    cv: new Set(['mode', 'anchors', 'folds', 'allowScaling']),
  },
});

function assertNoNestedNulls(val, pathLabel, toolName, depth = 0) {
  if (depth > 16) throw new Error(`Argument nesting depth exceeded in tool "${toolName}" at "${pathLabel}".`);
  if (val === null) throw new Error(`Null value at "${pathLabel}" is not permitted in tool "${toolName}".`);
  if (typeof val !== 'object') return;
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) assertNoNestedNulls(val[i], `${pathLabel}[${i}]`, toolName, depth + 1);
    return;
  }
  for (const [k, v] of Object.entries(val)) assertNoNestedNulls(v, `${pathLabel}.${k}`, toolName, depth + 1);
}

export async function executeV310McpTool(name, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error(`Tool "${name}" requires an object arguments payload.`);
  }
  assertNoNestedNulls(args, 'arguments', name);
  const modeMap = V310_ALLOWED_BY_MODE[name];
  if (!modeMap || typeof args.mode !== 'string' || !Object.hasOwn(modeMap, args.mode)) {
    throw new Error(`Invalid mode "${String(args.mode)}" in tool "${name}".`);
  }
  const allowedKeys = modeMap[args.mode];
  for (const k of Object.keys(args)) {
    if (!allowedKeys.has(k)) {
      throw new Error(`Argument "${k}" is not valid for mode "${args.mode}" in tool "${name}".`);
    }
  }

  if (name === 'ohge_herv_k_phylogeny') {
    const mod = await import('../dist/hervKPhylogeny.js');
    if (args.mode === 'catalogue') {
      return { summary: mod.HERV_K_CATALOGUE_SUMMARY, loci: mod.HERV_K_KEY_LOCI, citations: Object.values(mod.HERV_K_PHYLOGENY_CITATIONS) };
    }
    if (args.mode === 'age') return mod.estimateLtrInsertionAge(args);
    if (args.mode === 'excision') return mod.simulateSoloLtrExcisionTrajectory(args);
    if (args.mode === 'hwe') return mod.evaluateThreeStateHwe(args);
    throw new Error(`Invalid mode "${String(args.mode)}" in ohge_herv_k_phylogeny`);
  }

  if (name === 'ohge_imputation_bias_lab') {
    const mod = await import('../dist/imputationBiasLab.js');
    if (args.mode === 'evaluate') return mod.evaluateImputationBias(args);
    if (args.mode === 'compare') return mod.compareGlimpse2VsQuilt2(args);
    if (args.mode === 'curve') return mod.buildCoverageCliffCurve(args.macroRegion ?? 'europe', args.maf ?? 0.05, args.method ?? 'glimpse2');
    if (args.mode === 'parse_tsv') return mod.parseImputationQcTsv(args.tsvText);
    throw new Error(`Invalid mode "${String(args.mode)}" in ohge_imputation_bias_lab`);
  }

  if (name === 'ohge_multi_ancestry_finemap') {
    const mod = await import('../dist/multiAncestryFinemap.js');
    if (args.mode === 'presets') {
      return { presets: mod.EVOLUTIONARY_FINEMAP_PRESETS.map(p => ({ id: p.id, locus: p.locus, summary: p.summary })), citations: Object.values(mod.MULTI_ANCESTRY_FINEMAP_CITATIONS) };
    }
    if (args.mode === 'preset') {
      const p = mod.EVOLUTIONARY_FINEMAP_PRESETS.find(x => x.id === args.presetId);
      if (!p) throw new Error(`Unknown presetId "${String(args.presetId)}"`);
      return mod.runMultiAncestryFinemap(p.input);
    }
    if (args.mode === 'run') return mod.runMultiAncestryFinemap(args.input);
    throw new Error(`Invalid mode "${String(args.mode)}" in ohge_multi_ancestry_finemap`);
  }

  if (name === 'ohge_radiocarbon_reservoir_bayes') {
    const mod = await import('../dist/radiocarbonReservoirBayes.js');
    if (args.mode === 'calibrate') return mod.calibrateRadiocarbonDate(args);
    if (args.mode === 'trophic') return mod.estimateDietaryMarineFraction(args);
    if (args.mode === 'chain') return mod.calibrateOrderedStratigraphicChain(args.strata);
    throw new Error(`Invalid mode "${String(args.mode)}" in ohge_radiocarbon_reservoir_bayes`);
  }

  if (name === 'ohge_track_b_procrustes') {
    const mod = await import('../dist/trackBProcrustes.js');
    if (args.mode === 'info') {
      return { constants: mod.TRACK_B_PROCRUSTES_CONSTANTS, citations: Object.values(mod.TRACK_B_PROCRUSTES_CITATIONS) };
    }
    if (args.mode === 'cv') return mod.crossValidateTrackBProcrustes(args.anchors, { folds: args.folds, allowScaling: args.allowScaling });
    throw new Error(`Invalid mode "${String(args.mode)}" in ohge_track_b_procrustes`);
  }

  throw new Error(`Unknown v3.1.0 MCP tool "${name}"`);
}
