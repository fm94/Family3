import { describe, expect, it } from 'vitest';
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  PDF_MAX_POINTS,
  computeExportPlan,
  computeTiledPdfPlan,
  exportSvgSize,
  shrinkPlan,
  type ExportSettings,
  type RasterLimits,
} from '../../src/shared/exportPlan';
import { EXPORT_FOOTER_HEIGHT, EXPORT_HEADER_HEIGHT, EXPORT_MIN_WIDTH } from '../../src/shared/render';
import { BOTTOM_PAD, PAGE_PAD_X, TOP_PAD } from '../../src/shared/layout';

const desktop: RasterLimits = { maxDim: 28000, maxPixels: 120_000_000, label: 'desktop' };
const iphone: RasterLimits = { maxDim: 8192, maxPixels: 16_000_000, label: 'ios' };
const unbounded: RasterLimits = { maxDim: 100_000, maxPixels: 1_000_000_000, label: 'desktop' };

function settings(overrides: Partial<ExportSettings>): ExportSettings {
  return { format: 'png', scale: 1, includeChrome: true, ...overrides };
}

describe('export planner', () => {
  it('computes poster and bare SVG dimensions', () => {
    expect(exportSvgSize({ width: 4000, height: 1000 }, true)).toEqual({
      width: 4000,
      height: 1000 + EXPORT_HEADER_HEIGHT + EXPORT_FOOTER_HEIGHT,
    });
    expect(exportSvgSize({ width: 600, height: 300 }, true)).toEqual({
      width: EXPORT_MIN_WIDTH,
      height: 300 + EXPORT_HEADER_HEIGHT + EXPORT_FOOTER_HEIGHT,
    });
    expect(exportSvgSize({ width: 600, height: 300 }, false)).toEqual({ width: 600, height: 300 });
  });

  it('plans a standard PNG export', () => {
    const plan = computeExportPlan({ width: 4000, height: 1000 }, settings({ format: 'png', scale: 2 }), desktop);
    expect(plan.effectiveScale).toBe(2);
    expect(plan.pixelWidth).toBe(8000);
    expect(plan.pixelHeight).toBe(2 * (1000 + 142 + 48));
    expect(plan.capped).toBe(false);

    const bare = computeExportPlan({ width: 4000, height: 1000 }, settings({ format: 'png', scale: 3, includeChrome: false }), desktop);
    expect(bare.pixelWidth).toBe(12000);
    expect(bare.pixelHeight).toBe(3000);
    expect(bare.capped).toBe(false);

    const tiny = computeExportPlan({ width: 600, height: 300 }, settings({ format: 'png', scale: 1 }), desktop);
    expect(tiny.svgWidth).toBe(1120);
    expect(tiny.pixelWidth).toBe(1120);
  });

  it('caps PNG resolution to browser raster limits and reports it', () => {
    const plan = computeExportPlan({ width: 20000, height: 5000 }, settings({ format: 'png', scale: 2 }), desktop);
    expect(plan.capped).toBe(true);
    expect(plan.effectiveScale).toBeLessThan(2);
    expect(plan.pixelWidth).toBeLessThanOrEqual(desktop.maxDim);
    expect(plan.pixelHeight).toBeLessThanOrEqual(desktop.maxDim);
    expect(plan.pixelWidth * plan.pixelHeight).toBeLessThanOrEqual(desktop.maxPixels + 1);
    expect(plan.pixelWidth).toBe(Math.round(plan.svgWidth * plan.effectiveScale));

    const iphonePlan = computeExportPlan({ width: 4000, height: 1000 }, settings({ format: 'png', scale: 3 }), iphone);
    expect(iphonePlan.capped).toBe(true);
    expect(iphonePlan.pixelWidth).toBeLessThanOrEqual(8192);
    expect(iphonePlan.pixelWidth * iphonePlan.pixelHeight).toBeLessThanOrEqual(16_000_000 + 1);
    expect(iphonePlan.effectiveScale).toBeGreaterThan(1.8);
  });

  it('plans a single-page PDF poster at ~150 DPI', () => {
    const plan = computeExportPlan({ width: 4000, height: 1000 }, settings({ format: 'pdf', scale: 2 }), desktop);
    expect(plan.pixelWidth).toBe(8000);
    expect(plan.pixelHeight).toBe(2380);
    expect(plan.pdfPageWidthPt).toBeCloseTo(8000 * 0.48, 5);
    expect(plan.pdfPageHeightPt).toBeCloseTo(2380 * 0.48, 5);
    expect(plan.pdfDpi).toBeCloseTo(150, 5);
    expect(plan.capped).toBe(false);
  });

  it('keeps PDF pages inside the 200-inch PDF limit', () => {
    const plan = computeExportPlan({ width: 40000, height: 1000 }, settings({ format: 'pdf', scale: 1 }), unbounded);
    expect(plan.capped).toBe(true);
    expect(Math.max(plan.pdfPageWidthPt, plan.pdfPageHeightPt)).toBeCloseTo(PDF_MAX_POINTS, 4);
    expect(plan.pdfPageWidthPt).toBeLessThanOrEqual(PDF_MAX_POINTS + 0.01);
    expect(plan.pdfPageHeightPt).toBeLessThanOrEqual(PDF_MAX_POINTS + 0.01);
    expect(plan.pdfDpi).toBeGreaterThan(150);
  });

  it('plans SVG exports as uncapped vectors', () => {
    const huge = computeExportPlan({ width: 60000, height: 20000 }, settings({ format: 'svg', scale: 3 }), iphone);
    expect(huge.capped).toBe(false);
    expect(huge.effectiveScale).toBe(1);
    expect(huge.pixelWidth).toBe(huge.svgWidth);
    expect(huge.pixelHeight).toBe(huge.svgHeight);
    expect(huge.pdfDpi).toBe(0);
  });

  it('shrinks a failed raster plan while keeping the page ratio sensible', () => {
    const plan = computeExportPlan({ width: 4000, height: 1000 }, settings({ format: 'png', scale: 2 }), desktop);
    const smaller = shrinkPlan(plan, 0.72);
    expect(smaller.capped).toBe(true);
    expect(smaller.pixelWidth).toBe(Math.round(plan.pixelWidth * 0.72));
    expect(smaller.effectiveScale).toBeCloseTo(smaller.pixelWidth / plan.svgWidth, 6);

    const pdf = computeExportPlan({ width: 4000, height: 1000 }, settings({ format: 'pdf', scale: 2 }), desktop);
    const pdfSmaller = shrinkPlan(pdf, 0.5);
    expect(pdfSmaller.pdfPageWidthPt).toBeCloseTo(pdf.pdfPageWidthPt * 0.5, 1);
    expect(pdfSmaller.pdfDpi).toBeCloseTo(150, 1);
    expect(pdfSmaller.capped).toBe(true);
  });

  it('plans tree PDFs as portrait A4 tile pages, rotating wide trees to vertical', () => {
    const wideLayout = { width: 4000, height: 1000 };
    const wideW = 4000 - PAGE_PAD_X * 2;
    const wideH = 1000 - TOP_PAD - BOTTOM_PAD;
    const wide = computeTiledPdfPlan(wideLayout, settings({ format: 'pdf', scale: 2 }), desktop);
    expect(wide.pdfTiled).toBe(true);
    expect(wide.pdfRotated).toBe(true);
    expect(wide.pdfPageWidthPt).toBeCloseTo(A4_WIDTH_PT, 5);
    expect(wide.pdfPageHeightPt).toBeCloseTo(A4_HEIGHT_PT, 5);
    expect(wide.pdfPageWidthPt).toBeLessThan(wide.pdfPageHeightPt);
    expect(wide.pdfDpi).toBeCloseTo(150, 1);
    expect(wide.pixelWidth).toBe(Math.round((A4_WIDTH_PT / 72) * 150));
    expect(wide.svgWidth).toBe(wideW);
    expect(wide.svgHeight).toBe(wideH);
    expect(wide.effectiveScale).toBeCloseTo(wide.pixelWidth / wideH, 6);
    // Physical height after rotation fills the page width and is sliced into A4 pages.
    const expectedPages = Math.ceil(((A4_WIDTH_PT * wideW) / wideH) / A4_HEIGHT_PT - 1e-6);
    expect(wide.pdfPageCount).toBe(expectedPages);
    expect(wide.pdfPageCount).toBeGreaterThan(1);
    expect(wide.pixelHeight).toBe(Math.round((wide.pixelWidth * wideW) / wideH));
    expect(wide.capped).toBe(false);

    // A tall tree is already vertical: it is not rotated, but still fills page width and tiles.
    const tallW = 1000 - PAGE_PAD_X * 2;
    const tallH = 4000 - TOP_PAD - BOTTOM_PAD;
    const tall = computeTiledPdfPlan({ width: 1000, height: 4000 }, settings({ format: 'pdf', scale: 2 }), desktop);
    expect(tall.pdfRotated).toBe(false);
    expect(tall.pixelWidth).toBe(Math.round((A4_WIDTH_PT / 72) * 150));
    expect(tall.pdfPageCount).toBe(Math.ceil(((A4_WIDTH_PT * tallH) / tallW) / A4_HEIGHT_PT - 1e-6));
    expect(tall.pixelHeight).toBeGreaterThan(tall.pixelWidth);

    // A compact square tree fits on one A4 page without rotating.
    const compact = computeTiledPdfPlan({ width: 1000, height: 1000 }, settings({ format: 'pdf', scale: 2 }), desktop);
    expect(compact.pdfRotated).toBe(false);
    expect(compact.pdfPageCount).toBe(1);

    // Quality presets control raster DPI while the physical A4 page stays the same.
    const low = computeTiledPdfPlan(wideLayout, settings({ format: 'pdf', scale: 1 }), desktop);
    const high = computeTiledPdfPlan(wideLayout, settings({ format: 'pdf', scale: 3 }), desktop);
    expect(low.pdfDpi).toBeCloseTo(75, 1);
    expect(high.pdfDpi).toBeCloseTo(225, 1);
    expect(low.pdfPageWidthPt).toBe(wide.pdfPageWidthPt);
    expect(high.pdfPageWidthPt).toBe(wide.pdfPageWidthPt);
  });

  it('caps tiled PDF resolution to browser limits while keeping A4 pages intact', () => {
    const wide = computeTiledPdfPlan({ width: 60000, height: 1000 }, settings({ format: 'pdf', scale: 3 }), iphone);
    expect(wide.pdfTiled).toBe(true);
    expect(wide.capped).toBe(true);
    expect(wide.pixelWidth).toBeLessThanOrEqual(iphone.maxDim);
    expect(wide.pixelHeight).toBeLessThanOrEqual(iphone.maxDim);
    expect(wide.pixelWidth * wide.pixelHeight).toBeLessThanOrEqual(iphone.maxPixels + 1);
    expect(wide.pdfPageWidthPt).toBeCloseTo(A4_WIDTH_PT, 5);
    expect(wide.pdfPageHeightPt).toBeCloseTo(A4_HEIGHT_PT, 5);
    expect(wide.pdfPageCount).toBeGreaterThan(10);
    const shrunk = shrinkPlan(wide, 0.72);
    expect(shrunk.capped).toBe(true);
    expect(shrunk.pixelWidth).toBe(Math.round(wide.pixelWidth * 0.72));
    expect(shrunk.pdfPageCount).toBe(wide.pdfPageCount);
    expect(shrunk.pdfPageWidthPt).toBeCloseTo(A4_WIDTH_PT, 5);
    expect(shrunk.pdfDpi).toBeCloseTo(wide.pdfDpi * 0.72, 3);
  });

});
