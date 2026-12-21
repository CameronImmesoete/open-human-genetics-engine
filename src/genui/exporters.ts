/**
 * Standalone zero-JS accessible SVG, Print-Out Markdown, and CSP-strict offline Print-Out HTML
 * exporters for `GenUiSceneV1` (`./genui/exporters`).
 *
 * Pure ES2022 TypeScript: zero runtime dependencies, zero script or foreignObject sinks,
 * zero external image/font refs, strict 7-character HTML/XML entity escaping, forced white paper
 * `@media print` ink, and immutable Dual-Credit Plumbing Disclaimer Cartouche.
 */

import { auditGenUiConduct, formatCoarseDistanceBand, scrubSceneForPrivacy } from './privacy.js';
import {
  GENUI_THEME_PALETTES,
  type AdmixtureBarNode,
  type GenUiColorTokenId,
  type GenUiNodeV1,
  type GenUiSceneV1,
  type GenUiThemeId,
  type GenUiThemePalette,
} from './schema.js';
import { sanitizeExternalHref, validateGenUiSceneV1 } from './validator.js';

const ZERO_JS_PRINT_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none';";

/** Strict 7-character XML/HTML entity escaper (`&`, `<`, `>`, `"`, `'`, `/`, `` ` ``). */
export function escapeXmlHtml(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '&') out += '&amp;';
    else if (ch === '<') out += '&lt;';
    else if (ch === '>') out += '&gt;';
    else if (ch === '"') out += '&quot;';
    else if (ch === "'") out += '&#39;';
    else if (ch === '/') out += '&#x2F;';
    else if (ch === '`') out += '&#x60;';
    else out += ch;
  }
  return out;
}

function escapeMarkdownInline(raw: string, escapePipe = false): string {
  const collapsed = raw.replace(/[\r\n]+/g, ' ');
  let out = '';
  for (let i = 0; i < collapsed.length; i++) {
    const ch = collapsed[i];
    if (ch === '<') {
      out += '&lt;';
    } else if (ch === '>') {
      out += '&gt;';
    } else if (
      ch === '\\' ||
      ch === '[' ||
      ch === ']' ||
      ch === '(' ||
      ch === ')' ||
      ch === '`'
    ) {
      out += `\\${ch}`;
    } else if (escapePipe && ch === '|') {
      out += '\\|';
    } else {
      out += ch;
    }
  }
  return out;
}

function escapeMarkdownBlockLine(raw: string): string {
  const inline = escapeMarkdownInline(raw).trimStart();
  return inline
    .replace(/^([#>*+~_-])/, '\\$1')
    .replace(/^(\d+)\./, '$1\\.');
}

function escapeMarkdownHref(href: string): string {
  return href.replace(/\(/g, '%28').replace(/\)/g, '%29');
}

function formatAdmixtureDistanceDisplay(
  node: AdmixtureBarNode,
  scene: GenUiSceneV1,
  includePrivateCoords: boolean,
): string {
  if (node.fitDistanceBand) return node.fitDistanceBand;
  if (scene.privacyMode === 'private_redacted' && !includePrivateCoords) {
    return formatCoarseDistanceBand(node.fitDistance);
  }
  return node.fitDistance.toFixed(4);
}

function escapeJsonForScriptTag(jsonText: string): string {
  return jsonText
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function formatCartoucheText(scene: GenUiSceneV1): string {
  const runtimeSuffix = scene.attribution.agentRuntime ? ` (${scene.attribution.agentRuntime})` : '';
  return `Interactive GenUI Brief | Created by: ${scene.attribution.agentName}${runtimeSuffix} | Computation: open-human-genetics-engine v${scene.engineVersion} (immesoete.cam) | External Narrative Not Authored or Endorsed by Cameron Immesoete`;
}

function prepareSceneForExport(
  scene: GenUiSceneV1,
  includePrivateCoords: boolean,
): GenUiSceneV1 {
  const validated = validateGenUiSceneV1(scene);
  const conduct = auditGenUiConduct(validated);
  if (!conduct.ok) {
    throw new RangeError(
      `GENUI_CONDUCT_BLOCKED: Export refused by conduct audit (${conduct.findings.map(f => f.code).join(', ')}).`,
    );
  }
  return scrubSceneForPrivacy(validated, {
    includePrivateCoords,
    allowRamOnlyTainted: false,
  });
}

function swatchHex(palette: GenUiThemePalette, tone?: GenUiColorTokenId): string {
  return tone && Object.hasOwn(palette.swatches, tone) ? palette.swatches[tone] : palette.accent;
}

export interface RenderSvgOptions {
  readonly theme?: GenUiThemeId;
  readonly width?: number;
  readonly includePrivateCoords?: boolean;
}

/**
 * Render a validated `GenUiSceneV1` into a standalone accessible SVG (`role="img"`, `<title>`,
 * `<desc>`, `aria-labelledby`, zero script elements, zero foreignObject elements, zero external refs).
 */
export function renderGenUiSceneSvg(
  scene: GenUiSceneV1,
  options: RenderSvgOptions = {},
): string {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('renderGenUiSceneSvg options must be a plain object.');
  }
  const themeId: GenUiThemeId = options.theme ?? 'navy-gold-light';
  if (typeof themeId !== 'string' || !Object.hasOwn(GENUI_THEME_PALETTES, themeId)) {
    throw new RangeError(`Invalid GenUI theme "${String(themeId)}".`);
  }
  const width = options.width ?? 880;
  if (!Number.isInteger(width) || width < 320 || width > 2400) {
    throw new RangeError('SVG width must be an integer in [320, 2400].');
  }

  const includePrivateCoords = options.includePrivateCoords === true;
  const safeScene = prepareSceneForExport(scene, includePrivateCoords);
  const pal = GENUI_THEME_PALETTES[themeId];
  const pad = 24;
  const innerW = width - pad * 2;
  const parts: string[] = [];
  let y = 24;

  // Header block
  parts.push(
    `<rect x="${pad}" y="${y}" width="${innerW}" height="68" rx="8" fill="${pal.surface}" stroke="${pal.border}" stroke-width="1.5"/>`,
    `<text x="${pad + 16}" y="${y + 28}" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="700" fill="${pal.foreground}">${escapeXmlHtml(safeScene.title)}</text>`,
    `<text x="${pad + 16}" y="${y + 50}" font-family="system-ui, -apple-system, sans-serif" font-size="11" fill="${pal.muted}">${escapeXmlHtml(`Surface: ${safeScene.surface} | Engine v${safeScene.engineVersion} | Mode: ${safeScene.privacyMode}`)}</text>`,
  );
  y += 82;

  for (let i = 0; i < safeScene.nodes.length; i++) {
    const node = safeScene.nodes[i];
    const heading = node.title ?? node.type;
    if (node.type === 'MetricStrip') {
      const cardH = 66;
      const gap = 10;
      const count = node.items.length;
      const colW = Math.floor((innerW - gap * (count - 1)) / count);
      for (let k = 0; k < count; k++) {
        const it = node.items[k];
        const x = pad + k * (colW + gap);
        const accent = swatchHex(pal, it.tone);
        parts.push(
          `<rect x="${x}" y="${y}" width="${colW}" height="${cardH}" rx="6" fill="${pal.surface}" stroke="${pal.border}" stroke-width="1"/>`,
          `<rect x="${x}" y="${y}" width="4" height="${cardH}" rx="2" fill="${accent}"/>`,
          `<text x="${x + 12}" y="${y + 22}" font-family="system-ui, sans-serif" font-size="11" fill="${pal.muted}">${escapeXmlHtml(it.label.slice(0, 26))}</text>`,
          `<text x="${x + 12}" y="${y + 48}" font-family="system-ui, sans-serif" font-size="15" font-weight="700" fill="${pal.foreground}">${escapeXmlHtml(`${it.value}${it.unit ? ` ${it.unit}` : ''}`.slice(0, 28))}</text>`,
        );
      }
      y += cardH + 14;
    } else if (node.type === 'AdmixtureBar') {
      const h = 92;
      const distLabel = formatAdmixtureDistanceDisplay(node, safeScene, includePrivateCoords);
      parts.push(
        `<rect x="${pad}" y="${y}" width="${innerW}" height="${h}" rx="6" fill="${pal.surface}" stroke="${pal.border}" stroke-width="1"/>`,
        `<text x="${pad + 14}" y="${y + 22}" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="${pal.foreground}">${escapeXmlHtml(`${heading}: ${node.targetLabel} (d=${distLabel}, ADC=${node.adcPenalty}x)`)}</text>`,
      );
      const barX = pad + 14;
      const barW = innerW - 28;
      let cursor = barX;
      const total = node.segments.reduce((s, seg) => s + seg.sharePct, 0) || 100;
      for (let s = 0; s < node.segments.length; s++) {
        const remaining = barX + barW - cursor;
        if (remaining <= 0) break;
        const seg = node.segments[s];
        const segW = Math.max(2, Math.round((seg.sharePct / total) * barW));
        const drawW = Math.min(segW, remaining);
        parts.push(
          `<rect x="${cursor}" y="${y + 34}" width="${drawW}" height="22" fill="${swatchHex(pal, seg.tone)}"/>`,
        );
        cursor += drawW;
      }
      const legend = node.segments
        .slice(0, 5)
        .map(s => `${s.group} ${s.sharePct.toFixed(1)}%`)
        .join(' | ');
      parts.push(
        `<text x="${pad + 14}" y="${y + 76}" font-family="system-ui, sans-serif" font-size="11" fill="${pal.muted}">${escapeXmlHtml(legend.slice(0, 110))}</text>`,
      );
      y += h + 14;
    } else if (node.type === 'PcaMiniPlot') {
      const h = 180;
      const plotX = pad + 44;
      const plotY = y + 34;
      const plotW = innerW - 64;
      const plotH = 118;
      parts.push(
        `<rect x="${pad}" y="${y}" width="${innerW}" height="${h}" rx="6" fill="${pal.surface}" stroke="${pal.border}" stroke-width="1"/>`,
        `<text x="${pad + 14}" y="${y + 22}" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="${pal.foreground}">${escapeXmlHtml(`${heading} (${node.xAxisLabel} ${node.xVariancePct.toFixed(1)}% vs ${node.yAxisLabel} ${node.yVariancePct.toFixed(1)}%)`)}</text>`,
        `<rect x="${plotX}" y="${plotY}" width="${plotW}" height="${plotH}" fill="${pal.surfaceRecessed}" stroke="${pal.border}" stroke-width="1"/>`,
      );
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const pt of node.points) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
      }
      const spanX = maxX - minX || 1;
      const spanY = maxY - minY || 1;
      for (const pt of node.points) {
        const cx = Math.round(plotX + 10 + ((pt.x - minX) / spanX) * (plotW - 20));
        const cy = Math.round(plotY + plotH - 10 - ((pt.y - minY) / spanY) * (plotH - 20));
        const fill = swatchHex(pal, pt.tone);
        parts.push(`<circle cx="${cx}" cy="${cy}" r="${pt.isTarget ? 5 : 3.5}" fill="${fill}"/>`);
      }
      y += h + 14;
    } else if (node.type === 'AtlasSnapshot') {
      const h = 166;
      const mapX = pad + 14;
      const mapY = y + 34;
      const mapW = innerW - 28;
      const mapH = 114;
      parts.push(
        `<rect x="${pad}" y="${y}" width="${innerW}" height="${h}" rx="6" fill="${pal.surface}" stroke="${pal.border}" stroke-width="1"/>`,
        `<text x="${pad + 14}" y="${y + 22}" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="${pal.foreground}">${escapeXmlHtml(`${heading} (${node.region}, ${node.epochOrSlice})`)}</text>`,
        `<rect x="${mapX}" y="${mapY}" width="${mapW}" height="${mapH}" fill="${pal.surfaceRecessed}" stroke="${pal.border}" stroke-width="1"/>`,
      );
      const spanLon = node.bounds.maxLon - node.bounds.minLon || 1;
      const spanLat = node.bounds.maxLat - node.bounds.minLat || 1;
      for (const mk of node.markers) {
        const cx = Math.round(mapX + 8 + ((mk.lon - node.bounds.minLon) / spanLon) * (mapW - 16));
        const cy = Math.round(mapY + mapH - 8 - ((mk.lat - node.bounds.minLat) / spanLat) * (mapH - 16));
        const clampedX = Math.max(mapX + 6, Math.min(mapX + mapW - 6, cx));
        const clampedY = Math.max(mapY + 6, Math.min(mapY + mapH - 6, cy));
        parts.push(`<circle cx="${clampedX}" cy="${clampedY}" r="4" fill="${swatchHex(pal, mk.tone)}"/>`);
      }
      y += h + 14;
    } else if (node.type === 'LineageStoryboard') {
      const shownFrames = node.frames.slice(0, 4);
      const h = 38 + shownFrames.length * 24;
      parts.push(
        `<rect x="${pad}" y="${y}" width="${innerW}" height="${h}" rx="6" fill="${pal.surface}" stroke="${pal.border}" stroke-width="1"/>`,
        `<text x="${pad + 14}" y="${y + 22}" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="${pal.foreground}">${escapeXmlHtml(`${heading} (${node.frames.length} chronological chapters)`)}</text>`,
      );
      for (let fi = 0; fi < shownFrames.length; fi++) {
        const fr = shownFrames[fi];
        parts.push(
          `<text x="${pad + 16}" y="${y + 44 + fi * 22}" font-family="system-ui, sans-serif" font-size="11" fill="${pal.muted}">${escapeXmlHtml(`${fi + 1}. ${fr.yearRangeLabel}: ${fr.arrows.length} vectors (${fr.caption.slice(0, 74)})`)}</text>`,
        );
      }
      y += h + 14;
    } else if (node.type === 'ComparisonTable') {
      const shownRows = node.rows.slice(0, 6);
      const h = 44 + shownRows.length * 20;
      parts.push(
        `<rect x="${pad}" y="${y}" width="${innerW}" height="${h}" rx="6" fill="${pal.surface}" stroke="${pal.border}" stroke-width="1"/>`,
        `<text x="${pad + 14}" y="${y + 22}" font-family="system-ui, sans-serif" font-size="13" font-weight="700" fill="${pal.foreground}">${escapeXmlHtml(heading)}</text>`,
      );
      for (let ri = 0; ri < shownRows.length; ri++) {
        const line = shownRows[ri].join(' | ').slice(0, 108);
        parts.push(
          `<text x="${pad + 16}" y="${y + 44 + ri * 20}" font-family="ui-monospace, monospace" font-size="11" fill="${pal.foreground}">${escapeXmlHtml(line)}</text>`,
        );
      }
      y += h + 14;
    } else if (node.type === 'CaveatBanner') {
      const h = 58;
      const barColor = node.severity === 'critical' ? pal.dangerBorder : pal.accent;
      parts.push(
        `<rect x="${pad}" y="${y}" width="${innerW}" height="${h}" rx="6" fill="${node.severity === 'critical' ? pal.dangerBg : pal.surfaceRecessed}" stroke="${barColor}" stroke-width="1"/>`,
        `<rect x="${pad}" y="${y}" width="5" height="${h}" rx="2" fill="${barColor}"/>`,
        `<text x="${pad + 16}" y="${y + 22}" font-family="system-ui, sans-serif" font-size="11" font-weight="700" fill="${pal.foreground}">${escapeXmlHtml(`CAVEAT (${node.severity.toUpperCase()})`)}</text>`,
        `<text x="${pad + 16}" y="${y + 42}" font-family="system-ui, sans-serif" font-size="11" fill="${pal.muted}">${escapeXmlHtml(node.text.slice(0, 114))}</text>`,
      );
      y += h + 14;
    } else {
      const h = 50;
      const detail = summarizeGenericNode(node);
      parts.push(
        `<rect x="${pad}" y="${y}" width="${innerW}" height="${h}" rx="6" fill="${pal.surface}" stroke="${pal.border}" stroke-width="1"/>`,
        `<text x="${pad + 14}" y="${y + 20}" font-family="system-ui, sans-serif" font-size="12" font-weight="700" fill="${pal.foreground}">${escapeXmlHtml(heading)}</text>`,
        `<text x="${pad + 14}" y="${y + 38}" font-family="system-ui, sans-serif" font-size="11" fill="${pal.muted}">${escapeXmlHtml(detail.slice(0, 114))}</text>`,
      );
      y += h + 14;
    }
  }

  // Immutable Dual-Credit Plumbing Disclaimer Cartouche footer (two lines so disclaimer never truncates)
  const cartouche = formatCartoucheText(safeScene);
  const runtimeSuffix = safeScene.attribution.agentRuntime ? ` (${safeScene.attribution.agentRuntime})` : '';
  const cartoucheLine1 = `Interactive GenUI Brief | Created by: ${safeScene.attribution.agentName}${runtimeSuffix} | Computation: open-human-genetics-engine v${safeScene.engineVersion} (immesoete.cam)`;
  const cartoucheLine2 = 'External Narrative Not Authored or Endorsed by Cameron Immesoete';
  parts.push(
    `<rect x="${pad}" y="${y}" width="${innerW}" height="52" rx="6" fill="${pal.surfaceRecessed}" stroke="${pal.accent}" stroke-width="1.5"/>`,
    `<text x="${pad + 12}" y="${y + 20}" font-family="system-ui, sans-serif" font-size="10" fill="${pal.muted}">${escapeXmlHtml(cartoucheLine1.slice(0, 128))}</text>`,
    `<text x="${pad + 12}" y="${y + 38}" font-family="system-ui, sans-serif" font-size="10" font-weight="600" fill="${pal.foreground}">${escapeXmlHtml(cartoucheLine2)}</text>`,
  );
  const totalHeight = y + 72;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}" role="img" aria-labelledby="genui-title genui-desc">`,
    `<title id="genui-title">${escapeXmlHtml(safeScene.title)}</title>`,
    `<desc id="genui-desc">${escapeXmlHtml(cartouche)}</desc>`,
    `<rect x="0" y="0" width="${width}" height="${totalHeight}" fill="${pal.background}"/>`,
    ...parts,
    '</svg>',
  ].join('');
}

function summarizeGenericNode(node: GenUiNodeV1): string {
  switch (node.type) {
    case 'TraitCard':
      return `${node.displayName} (${node.traitId}, ${node.epoch}): ${node.bars.map(b => `${b.group} ${b.derivedAllelePct.toFixed(1)}%`).join(', ')}`;
    case 'RsidExplorerCard':
      return `${node.rsid} (${node.gene}, ${node.evidenceTier}): ${node.summary}`;
    case 'CalculatorScenarioCard':
      return `${node.calculatorName} (${node.suiteId}): ${node.outputs.map(o => `${o.label}=${o.value}`).join(', ')}`;
    case 'CitationLedger':
      return `${node.entries.length} cited studies: ${node.entries.slice(0, 3).map(e => e.shortLabel).join('; ')}`;
    case 'ControlBar':
      return `${node.controls.length} declarative controls (${node.controls.map(c => c.label).join(', ')})`;
    case 'LocalFileDropzone':
      return `Local RAM-only dropzone (${node.accept}, max ${node.maxFileBytes} B)`;
    case 'AudioSignalDeck':
      return `WebAudio overtone deck (${node.instrumentId}, ${node.fundamentalHz} Hz, ${node.temperament}, maxGain=${node.maxGain})`;
    default:
      return node.type;
  }
}

export interface RenderMarkdownOptions {
  readonly includePrivateCoords?: boolean;
}

/** Render a validated `GenUiSceneV1` into structured Print-Out Markdown with dual attribution. */
export function renderGenUiSceneMarkdown(
  scene: GenUiSceneV1,
  options: RenderMarkdownOptions = {},
): string {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('renderGenUiSceneMarkdown options must be a plain object.');
  }
  const includePrivateCoords = options.includePrivateCoords === true;
  const safeScene = prepareSceneForExport(scene, includePrivateCoords);
  const lines: string[] = [
    `# ${escapeMarkdownInline(safeScene.title)}`,
    '',
    `> ${escapeMarkdownInline(formatCartoucheText(safeScene))}`,
    '',
  ];
  if (safeScene.subtitle) {
    lines.push(escapeMarkdownBlockLine(safeScene.subtitle), '');
  }

  for (let i = 0; i < safeScene.nodes.length; i++) {
    const node = safeScene.nodes[i];
    const heading = node.title ?? node.type;
    lines.push(`## ${escapeMarkdownInline(heading)}`, '');

    switch (node.type) {
      case 'MetricStrip':
        for (const it of node.items) {
          lines.push(
            `- **${escapeMarkdownInline(it.label)}:** ${escapeMarkdownInline(it.value)}${it.unit ? ` ${escapeMarkdownInline(it.unit)}` : ''}${it.delta ? ` (${escapeMarkdownInline(it.delta)})` : ''}`,
          );
        }
        break;
      case 'AdmixtureBar': {
        const distLabel = formatAdmixtureDistanceDisplay(node, safeScene, includePrivateCoords);
        lines.push(
          `- **Target:** ${escapeMarkdownInline(node.targetLabel)} | **Preset:** \`${escapeMarkdownInline(node.presetId)}\` | **L2 Distance:** ${escapeMarkdownInline(distLabel)} | **ADC:** ${node.adcPenalty}x`,
        );
        for (const seg of node.segments) {
          lines.push(`- ${escapeMarkdownInline(seg.group)}: ${seg.sharePct.toFixed(2)}%`);
        }
        break;
      }
      case 'PcaMiniPlot':
        lines.push(
          `Projection: ${escapeMarkdownInline(node.xAxisLabel)} (${node.xVariancePct.toFixed(1)}%) vs ${escapeMarkdownInline(node.yAxisLabel)} (${node.yVariancePct.toFixed(1)}%), ${node.points.length} plotted points.`,
        );
        break;
      case 'AtlasSnapshot':
        lines.push(`Region: ${escapeMarkdownInline(node.region)} (${escapeMarkdownInline(node.epochOrSlice)}), markers: ${node.markers.length}.`);
        if (node.voidCounts) {
          lines.push(`Support grid: ${node.voidCounts.supported} supported, ${node.voidCounts.unsampled} unsampled, ${node.voidCounts.cremationDip} cremation dip.`);
        }
        break;
      case 'LineageStoryboard':
        for (let fi = 0; fi < node.frames.length; fi++) {
          const fr = node.frames[fi];
          lines.push(
            `${fi + 1}. **${escapeMarkdownInline(fr.yearRangeLabel)}** (${escapeMarkdownInline(fr.fromSlice)} -> ${escapeMarkdownInline(fr.toSlice)}): ${escapeMarkdownInline(fr.caption)}`,
          );
        }
        break;
      case 'TraitCard':
        lines.push(`Trait: ${escapeMarkdownInline(node.displayName)} (\`${escapeMarkdownInline(node.traitId)}\`, ${escapeMarkdownInline(node.epoch)})`);
        for (const b of node.bars) {
          lines.push(`- ${escapeMarkdownInline(b.group)}: ${b.derivedAllelePct.toFixed(1)}% (n=${b.sampleCount})`);
        }
        break;
      case 'RsidExplorerCard':
        lines.push(
          `- **${escapeMarkdownInline(node.rsid)}** (${escapeMarkdownInline(node.gene)}, ${escapeMarkdownInline(node.domain)}, ${escapeMarkdownInline(node.evidenceTier)}): ${escapeMarkdownInline(node.summary)}`,
        );
        if (node.continentalAf.length > 0) {
          lines.push(`- Continental AF: ${node.continentalAf.map(a => `${a.pop} ${a.freqPct.toFixed(1)}%`).join(', ')}`);
        }
        break;
      case 'CalculatorScenarioCard':
        lines.push(`Suite: ${escapeMarkdownInline(node.suiteId)} | Formula: ${escapeMarkdownInline(node.formulaText)}`);
        for (const o of node.outputs) {
          lines.push(`- **${escapeMarkdownInline(o.label)}:** ${escapeMarkdownInline(o.value)}`);
        }
        break;
      case 'CitationLedger':
        for (const e of node.entries) {
          const href = e.doi ? escapeMarkdownHref(sanitizeExternalHref(e.doi)) : null;
          const safeLabel = escapeMarkdownInline(e.shortLabel);
          const safeId = escapeMarkdownInline(e.citationId);
          lines.push(href ? `- [${safeLabel}](${href}) (\`${safeId}\`)` : `- ${safeLabel} (\`${safeId}\`)`);
        }
        break;
      case 'CaveatBanner':
        lines.push(`> **${node.severity.toUpperCase()}:** ${escapeMarkdownInline(node.text)}`);
        break;
      case 'ComparisonTable':
        lines.push(`| ${node.columns.map(c => escapeMarkdownInline(c.label, true)).join(' | ')} |`);
        lines.push(`| ${node.columns.map(c => (c.align === 'right' ? '---:' : '---')).join(' | ')} |`);
        for (const row of node.rows) {
          lines.push(`| ${row.map(cell => escapeMarkdownInline(cell, true)).join(' | ')} |`);
        }
        break;
      default:
        lines.push(escapeMarkdownBlockLine(summarizeGenericNode(node)));
        break;
    }
    lines.push('');
  }

  return lines.join('\n');
}

export interface RenderPrintHtmlOptions {
  readonly theme?: GenUiThemeId;
  readonly embedSceneJson?: boolean;
  readonly includePrivateCoords?: boolean;
}

/**
 * Render a standalone, zero-JS, zero-network, CSP-strict offline Print-Out HTML report
 * (`<meta charset="utf-8">` first, strict `script-src 'none'` CSP second, 7-char HTML escaping,
 * forced white-paper `#ffffff` / `#111111` `@media print`, immutable top & bottom Cartouche).
 */
export function renderGenUiScenePrintHtml(
  scene: GenUiSceneV1,
  options: RenderPrintHtmlOptions = {},
): string {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new RangeError('renderGenUiScenePrintHtml options must be a plain object.');
  }
  const themeId: GenUiThemeId = options.theme ?? 'navy-gold-light';
  if (typeof themeId !== 'string' || !Object.hasOwn(GENUI_THEME_PALETTES, themeId)) {
    throw new RangeError(`Invalid GenUI theme "${String(themeId)}".`);
  }
  const includePrivateCoords = options.includePrivateCoords === true;
  const safeScene = prepareSceneForExport(scene, includePrivateCoords);
  const pal = GENUI_THEME_PALETTES[themeId];
  const cartouche = formatCartoucheText(safeScene);

  const nodeBlocks: string[] = [];
  for (let i = 0; i < safeScene.nodes.length; i++) {
    const node = safeScene.nodes[i];
    const heading = escapeXmlHtml(node.title ?? node.type);
    let inner = '';

    if (node.type === 'MetricStrip') {
      inner = `<div class="kpi-grid">${node.items
        .map(
          it =>
            `<div class="kpi"><div class="kpi-l">${escapeXmlHtml(it.label)}</div><div class="kpi-v">${escapeXmlHtml(it.value)}${it.unit ? ` ${escapeXmlHtml(it.unit)}` : ''}</div></div>`,
        )
        .join('')}</div>`;
    } else if (node.type === 'ComparisonTable') {
      const ths = node.columns
        .map(c => `<th class="align-${c.align}">${escapeXmlHtml(c.label)}</th>`)
        .join('');
      const trs = node.rows
        .map(
          r =>
            `<tr>${r
              .map((cell, ci) => `<td class="align-${node.columns[ci].align}">${escapeXmlHtml(cell)}</td>`)
              .join('')}</tr>`,
        )
        .join('');
      inner = `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
    } else if (node.type === 'CitationLedger') {
      inner = `<ul>${node.entries
        .map(e => {
          const href = e.doi ? sanitizeExternalHref(e.doi) : null;
          return href
            ? `<li><a href="${escapeXmlHtml(href)}" target="_blank" rel="noopener noreferrer nofollow ugc">${escapeXmlHtml(e.shortLabel)}</a></li>`
            : `<li>${escapeXmlHtml(e.shortLabel)}</li>`;
        })
        .join('')}</ul>`;
    } else if (node.type === 'CaveatBanner') {
      inner = `<div class="caveat caveat-${node.severity}"><strong>${escapeXmlHtml(node.severity.toUpperCase())}:</strong> ${escapeXmlHtml(node.text)}</div>`;
    } else if (node.type === 'AdmixtureBar') {
      const distLabel = formatAdmixtureDistanceDisplay(node, safeScene, includePrivateCoords);
      inner = `<p>${escapeXmlHtml(`${node.targetLabel} | Preset: ${node.presetId} | L2 Distance: ${distLabel} | ADC: ${node.adcPenalty}x`)}</p><ul>${node.segments
        .map(s => `<li>${escapeXmlHtml(s.group)}: ${s.sharePct.toFixed(2)}%</li>`)
        .join('')}</ul>`;
    } else if (node.type === 'LineageStoryboard') {
      inner = `<ol>${node.frames
        .map(
          fr =>
            `<li><strong>${escapeXmlHtml(fr.yearRangeLabel)}</strong>: ${escapeXmlHtml(fr.caption)}</li>`,
        )
        .join('')}</ol>`;
    } else {
      inner = `<p>${escapeXmlHtml(summarizeGenericNode(node))}</p>`;
    }

    nodeBlocks.push(`<section class="card print-break-avoid"><h2>${heading}</h2>${inner}</section>`);
  }

  const embeddedJson = options.embedSceneJson
    ? `<script id="genui-scene-v1" type="application/json">${escapeJsonForScriptTag(JSON.stringify(safeScene))}</script>`
    : '';

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${ZERO_JS_PRINT_CSP}">`,
    `<title>${escapeXmlHtml(safeScene.title)}</title>`,
    `<style>:root{color-scheme:${pal.mode};background:${pal.background};color:${pal.foreground};font-family:system-ui,-apple-system,sans-serif;}body{margin:0 auto;max-width:960px;padding:24px;line-height:1.5;}.cartouche{border:2px solid ${pal.accent};background:${pal.surfaceRecessed};padding:10px 14px;border-radius:6px;font-size:12px;margin:12px 0;print-color-adjust:exact;}.card{background:${pal.surface};border:1px solid ${pal.border};border-radius:8px;padding:16px;margin:14px 0;}.print-break-avoid{break-inside:avoid;page-break-inside:avoid;}.kpi-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;}.kpi{background:${pal.surfaceRecessed};border:1px solid ${pal.border};border-radius:6px;padding:10px;}.kpi-l{font-size:11px;color:${pal.muted};}.kpi-v{font-size:16px;font-weight:700;}table{width:100%;border-collapse:collapse;font-size:13px;}th,td{padding:6px 8px;border-bottom:1px solid ${pal.border};}.align-left{text-align:left;}.align-right{text-align:right;}.caveat{border-left:4px solid ${pal.accent};padding:10px 12px;background:${pal.surfaceRecessed};print-color-adjust:exact;}.caveat-critical{border-left-color:${pal.dangerBorder};background:${pal.dangerBg};color:${pal.dangerText};}@media print{html,body,.card,.kpi,.caveat{background:#ffffff!important;background-image:none!important;color:#111111!important;border-color:#cbd5e1!important;box-shadow:none!important;color-scheme:light!important;}h1,h2,h3{color:#000000!important;break-after:avoid;page-break-after:avoid;}.kpi-l,th{color:#334155!important;}a{color:#002676!important;text-decoration:underline;}}</style>`,
    '</head>',
    '<body class="genui-print-root">',
    `<div class="cartouche" role="note">${escapeXmlHtml(cartouche)}</div>`,
    `<h1>${escapeXmlHtml(safeScene.title)}</h1>`,
    safeScene.subtitle ? `<p>${escapeXmlHtml(safeScene.subtitle)}</p>` : '',
    ...nodeBlocks,
    `<div class="cartouche" role="note">${escapeXmlHtml(cartouche)}</div>`,
    embeddedJson,
    '</body>',
    '</html>',
  ].join('');
}
