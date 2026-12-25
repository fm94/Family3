import { BOTTOM_PAD, PAGE_PAD_X, TOP_PAD, type FamilyLayout } from './layout';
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
  /** PDF only: 1 for poster sheets, or the number of A4 pages for tree PDFs. */
  pdfPageCount: number;
  /** True when the tree PDF is tiled across portrait A4 pages. */
  pdfTiled?: boolean;
  /** True when the wide diagram was rotated 90° so its long axis runs vertically. */
  pdfRotated?: boolean;
  /** Oriented diagram width in SVG units (short side used to fill the A4 page width). */
  pdfOrientedWidth?: number;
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
    pdfPageCount: 0,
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
    pdfPageCount: 1,
  };
}

/** ISO A4 portrait page in PDF points. */
export const A4_WIDTH_PT = (210 / 25.4) * 72; // 595.28 pt
export const A4_HEIGHT_PT = (297 / 25.4) * 72; // 841.89 pt

/**
 * Plan a printable tree PDF made of portrait A4 pages with a transparent background.
 * A wide diagram is turned 90° so its long axis runs vertically; the short axis is scaled to
 * fill the full page width (210 mm), and the long axis is sliced down consecutive A4 pages.
 * A diagram that is already taller than wide stays upright and is sliced the same way.
 * Raster resolution follows the requested quality (~75 / 150 / 225 DPI) and is capped by the
 * browser canvas limits, automatically lowering DPI while keeping the page size fixed.
 */
export function computeTiledPdfPlan(
  layout: Pick<FamilyLayout, 'width' | 'height'>,
  settings: ExportSettings,
  limits: RasterLimits,
): ExportPlan {
  // Tiled PDFs always export the tree diagram alone, cropped tight to its content bounds so
  // the diagram itself fills the full page width edge to edge.
  const svgWidth = Math.max(1, layout.width - PAGE_PAD_X * 2);
  const svgHeight = Math.max(1, layout.height - TOP_PAD - BOTTOM_PAD);
  const rotated = svgWidth > svgHeight;
  const orientedWidth = rotated ? svgHeight : svgWidth;
  const orientedHeight = rotated ? svgWidth : svgHeight;
  const requestedScale = Math.max(0.25, settings.scale);
  // 2× is the default 150 DPI print quality; 1× is 75 DPI and 3× is 225 DPI.
  const targetDpi = PDF_NOMINAL_DPI * Math.max(0.5, Math.min(1.5, requestedScale / 2));
  const desiredWidthPx = Math.max(1, Math.round((A4_WIDTH_PT / 72) * targetDpi));
  const widthByDim = limits.maxDim * (orientedWidth / orientedHeight);
  const widthByArea = Math.sqrt((limits.maxPixels * orientedWidth) / orientedHeight);
  const maxWidthPx = Math.max(1, Math.floor(Math.min(limits.maxDim, widthByDim, widthByArea)));
  const pixelWidth = Math.max(1, Math.min(desiredWidthPx, maxWidthPx));
  const pixelHeight = Math.max(1, Math.round((pixelWidth * orientedHeight) / orientedWidth));
  const effectiveScale = pixelWidth / Math.max(1, orientedWidth);
  const capped = pixelWidth < desiredWidthPx - 1e-6;
  const pdfDpi = pixelWidth / (A4_WIDTH_PT / 72);
  const pageContentHeightPx = (pixelWidth * A4_HEIGHT_PT) / A4_WIDTH_PT;
  const pdfPageCount = Math.max(1, Math.ceil(pixelHeight / pageContentHeightPx - 1e-6));
  return {
    format: 'pdf',
    svgWidth,
    svgHeight,
    requestedScale,
    effectiveScale,
    pixelWidth,
    pixelHeight,
    capped,
    pdfPageWidthPt: A4_WIDTH_PT,
    pdfPageHeightPt: A4_HEIGHT_PT,
    pdfDpi,
    pdfPageCount,
    pdfTiled: true,
    pdfRotated: rotated,
    pdfOrientedWidth: orientedWidth,
  };
}

/** Recompute a plan after a failed rasterisation attempt at a reduced resolution. */
export function shrinkPlan(plan: ExportPlan, factor: number): ExportPlan {
  const pixelWidth = Math.max(1, Math.round(plan.pixelWidth * factor));
  const pixelHeight = Math.max(1, Math.round(plan.pixelHeight * factor));
  const effectiveScale = pixelWidth / Math.max(1, plan.svgWidth);
  if (plan.pdfTiled) {
    return {
      ...plan,
      pixelWidth,
      pixelHeight,
      effectiveScale: pixelWidth / Math.max(1, plan.pdfOrientedWidth ?? plan.svgWidth),
      capped: true,
      pdfDpi: plan.pdfDpi * factor,
    };
  }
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
