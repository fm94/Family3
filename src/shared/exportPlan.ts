import type { FamilyLayout } from './layout';
import { EXPORT_FOOTER_HEIGHT, EXPORT_HEADER_HEIGHT, EXPORT_MIN_WIDTH } from './render';

export type ExportFormat = 'png' | 'pdf' | 'svg';

export interface ExportSettings {
  format: ExportFormat;
  /** Requested raster multiplier: 1, 2 or 3. Ignored for SVG. */
  scale: number;
  /** Include the title, legend and footer ("poster"). */
  includeChrome: boolean;
}

export interface RasterLimits {
  maxDim: number;
  maxPixels: number;
  label: 'desktop' | 'low-memory' | 'ios';
}

export interface ExportPlan {
  format: ExportFormat;
  svgWidth: number;
  svgHeight: number;
  requestedScale: number;
  effectiveScale: number;
  pixelWidth: number;
  pixelHeight: number;
  /** True when browser/canvas limits reduced the resolution below what was requested. */
  capped: boolean;
  /** PDF only: physical page size in points and effective image DPI. */
  pdfPageWidthPt: number;
  pdfPageHeightPt: number;
  pdfDpi: number;
}

export const PDF_MAX_POINTS = 14400; // 200 inches — the PDF spec's page limit.
export const PDF_NOMINAL_DPI = 150;

/** Final SVG canvas size including optional poster chrome. */
export function exportSvgSize(layout: Pick<FamilyLayout, 'width' | 'height'>, includeChrome: boolean): { width: number; height: number } {
  if (!includeChrome) return { width: Math.max(1, layout.width), height: Math.max(1, layout.height) };
  return {
    width: Math.max(layout.width, EXPORT_MIN_WIDTH),
    height: layout.height + EXPORT_HEADER_HEIGHT + EXPORT_FOOTER_HEIGHT,
  };
}

/**
 * Work out exactly what an export will produce before running it, so the dialog can show
 * real pixel dimensions and warn when a huge tree hits the browser's raster limits.
 */
export function computeExportPlan(
  layout: Pick<FamilyLayout, 'width' | 'height'>,
  settings: ExportSettings,
  limits: RasterLimits,
): ExportPlan {
  const { width: svgWidth, height: svgHeight } = exportSvgSize(layout, settings.includeChrome);
  const base: ExportPlan = {
    format: settings.format,
    svgWidth,
    svgHeight,
    requestedScale: settings.scale,
    effectiveScale: 1,
    pixelWidth: svgWidth,
    pixelHeight: svgHeight,
    capped: false,
    pdfPageWidthPt: 0,
    pdfPageHeightPt: 0,
    pdfDpi: 0,
  };
  if (settings.format === 'svg') return base;

  const requested = Math.max(0.25, settings.scale);
  const areaCap = Math.sqrt(limits.maxPixels / (svgWidth * svgHeight));
  const dimCap = Math.min(limits.maxDim / svgWidth, limits.maxDim / svgHeight);
  const capScale = Math.min(areaCap, dimCap);
  const targetScale = Math.min(requested, capScale);
  // Floor keeps the raster safely inside both the per-side and total-pixel limits.
  let pixelWidth = Math.max(1, Math.floor(svgWidth * targetScale));
  let pixelHeight = Math.max(1, Math.floor(svgHeight * targetScale));
  if (pixelWidth * pixelHeight > limits.maxPixels) {
    const safety = Math.sqrt((limits.maxPixels * 0.999) / (pixelWidth * pixelHeight));
    pixelWidth = Math.max(1, Math.floor(pixelWidth * safety));
    pixelHeight = Math.max(1, Math.floor(pixelHeight * safety));
  }
  if (pixelWidth > limits.maxDim) pixelWidth = limits.maxDim;
  if (pixelHeight > limits.maxDim) pixelHeight = limits.maxDim;
  const effectiveScale = pixelWidth / svgWidth;
  const capped = effectiveScale < requested - 1e-6;

  if (settings.format === 'png') {
    return { ...base, effectiveScale, pixelWidth, pixelHeight, capped };
  }

  // PDF: a single poster page sized for ~150 DPI, scaled down to fit the 200-inch PDF limit.
  let pdfPageWidthPt = (pixelWidth * 72) / PDF_NOMINAL_DPI;
  let pdfPageHeightPt = (pixelHeight * 72) / PDF_NOMINAL_DPI;
  const pdfShrink = Math.min(1, PDF_MAX_POINTS / Math.max(pdfPageWidthPt, pdfPageHeightPt));
  pdfPageWidthPt *= pdfShrink;
  pdfPageHeightPt *= pdfShrink;
  const pdfDpi = pixelWidth / (pdfPageWidthPt / 72);
  return {
    ...base,
    effectiveScale,
    pixelWidth,
    pixelHeight,
    capped: capped || pdfShrink < 1,
    pdfPageWidthPt,
    pdfPageHeightPt,
    pdfDpi,
  };
}

/** Recompute a plan after a failed rasterisation attempt at a reduced resolution. */
export function shrinkPlan(plan: ExportPlan, factor: number): ExportPlan {
  const pixelWidth = Math.max(1, Math.round(plan.pixelWidth * factor));
  const pixelHeight = Math.max(1, Math.round(plan.pixelHeight * factor));
  const effectiveScale = pixelWidth / Math.max(1, plan.svgWidth);
  if (plan.format === 'pdf') {
    let pdfPageWidthPt = (pixelWidth * 72) / PDF_NOMINAL_DPI;
    let pdfPageHeightPt = (pixelHeight * 72) / PDF_NOMINAL_DPI;
    const pdfShrink = Math.min(1, PDF_MAX_POINTS / Math.max(pdfPageWidthPt, pdfPageHeightPt));
    pdfPageWidthPt *= pdfShrink;
    pdfPageHeightPt *= pdfShrink;
    return {
      ...plan,
      pixelWidth,
      pixelHeight,
      effectiveScale,
      capped: true,
      pdfPageWidthPt,
      pdfPageHeightPt,
      pdfDpi: pixelWidth / (pdfPageWidthPt / 72),
    };
  }
  return { ...plan, pixelWidth, pixelHeight, effectiveScale, capped: true };
}
