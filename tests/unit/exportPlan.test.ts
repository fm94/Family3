import { describe, expect, it } from 'vitest';
import {
  PDF_MAX_POINTS,
  computeExportPlan,
  exportSvgSize,
  shrinkPlan,
  type ExportSettings,
  type RasterLimits,
} from '../../src/shared/exportPlan';
import { EXPORT_FOOTER_HEIGHT, EXPORT_HEADER_HEIGHT, EXPORT_MIN_WIDTH } from '../../src/shared/render';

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
});
