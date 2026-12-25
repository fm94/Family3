import frauncesLatinExt from '@fontsource-variable/fraunces/files/fraunces-latin-ext-wght-normal.woff2?url';
import frauncesLatin from '@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2?url';
import manropeLatinExt from '@fontsource-variable/manrope/files/manrope-latin-ext-wght-normal.woff2?url';
import manropeLatin from '@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2?url';
import type { FamilyProject } from '../shared/types';
import type { FamilyLayout } from '../shared/layout';
import {
  computeExportPlan,
  shrinkPlan,
  type ExportPlan,
  type ExportSettings,
  type RasterLimits,
} from '../shared/exportPlan';
import { renderExportSvg } from '../shared/render';
import { renderFanChartSvg, renderFullFanChartSvg, type FanChartData } from '../shared/fanChart';
import { buildTimeline, renderTimelineSvg } from '../shared/timeline';
import { displayName } from '../shared/model';
import { sanitizeFilename } from '../shared/dates';
import { t } from '../shared/i18n';

const LATIN_EXT =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF';
const LATIN =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

interface FontFaceSource {
  family: string;
  weight: string;
  url: string;
  range: string;
}

const FONT_SOURCES: FontFaceSource[] = [
  { family: 'Fraunces Variable', weight: '100 900', url: frauncesLatinExt, range: LATIN_EXT },
  { family: 'Fraunces Variable', weight: '100 900', url: frauncesLatin, range: LATIN },
  { family: 'Manrope Variable', weight: '200 800', url: manropeLatinExt, range: LATIN_EXT },
  { family: 'Manrope Variable', weight: '200 800', url: manropeLatin, range: LATIN },
];

/** Conservative browser canvas limits. Safari on iOS has a much smaller area cap than desktops. */
export function detectRasterLimits(): RasterLimits {
  const nav = navigator as Navigator & { deviceMemory?: number };
  const isIOS =
    /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  if (isIOS) return { maxDim: 8192, maxPixels: 16_000_000, label: 'ios' };
  const memory = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : 8;
  if (memory <= 2) return { maxDim: 16384, maxPixels: 48_000_000, label: 'low-memory' };
  if (memory <= 4) return { maxDim: 20000, maxPixels: 80_000_000, label: 'low-memory' };
  return { maxDim: 28000, maxPixels: 120_000_000, label: 'desktop' };
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : '');
    };
    reader.onerror = () => reject(new Error(t('client.fontReadError')));
    reader.readAsDataURL(blob);
  });
}

let fontCssPromise: Promise<string> | null = null;

/** Embed the bundled Fraunces + Manrope subsets as base64 @font-face rules (cached). */
export function loadExportFontCss(): Promise<string> {
  if (!fontCssPromise) {
    fontCssPromise = (async () => {
      const rules = await Promise.all(
        FONT_SOURCES.map(async (source) => {
          try {
            const response = await fetch(source.url);
            if (!response.ok) return '';
            const base64 = await blobToBase64(await response.blob());
            if (!base64) return '';
            return `@font-face{font-family:'${source.family}';font-style:normal;font-weight:${source.weight};font-display:block;src:url(data:font/woff2;base64,${base64}) format('woff2');unicode-range:${source.range};}`;
          } catch {
            return '';
          }
        }),
      );
      return rules.filter(Boolean).join('\n');
    })();
  }
  return fontCssPromise;
}

async function drawSvgToCanvas(
  svg: string,
  svgWidth: number,
  svgHeight: number,
  pixelWidth: number,
  pixelHeight: number,
): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error(t('client.rasteriseFailed')));
      image.src = url;
    });
    try {
      await image.decode();
    } catch {
      // Some browsers reject decode() for SVG images that are nevertheless ready to draw.
    }
    const canvas = document.createElement('canvas');
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t('client.noCanvas'));
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.setTransform(pixelWidth / svgWidth, 0, 0, pixelHeight / svgHeight, 0, 0);
    context.drawImage(image, 0, 0, svgWidth, svgHeight);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error(t('client.imageTooLarge')));
      }, 'image/png');
    } catch (error) {
      reject(error instanceof Error ? error : new Error(t('client.pngFailed')));
    }
  });
}

async function buildPdf(jpegDataUrl: string, plan: ExportPlan, title: string): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const width = plan.pdfPageWidthPt;
  const height = plan.pdfPageHeightPt;
  const pdf = new jsPDF({
    orientation: width >= height ? 'landscape' : 'portrait',
    unit: 'pt',
    format: [width, height],
    compress: true,
  });
  pdf.addImage(jpegDataUrl, 'JPEG', 0, 0, width, height, undefined, 'FAST');
  pdf.setProperties({
    title,
    subject: t('client.defaultTitle'),
    creator: 'Rootline',
    author: title,
  });
  return pdf.output('blob');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export interface ExportResult {
  blob: Blob;
  filename: string;
  plan: ExportPlan;
  widthPx?: number;
  heightPx?: number;
}

export interface ExportTaskOptions {
  exportedAt?: Date;
  onProgress?: (message: string) => void;
  /** Override limits in tests; defaults to the current browser. */
  limits?: RasterLimits;
}

/**
 * Render the complete family tree as a downloadable PNG, single-page poster PDF, or vector SVG.
 * If a raster attempt fails (memory / canvas limits), it automatically retries at lower scale.
 */
export async function exportFamilyTree(
  project: FamilyProject,
  layout: FamilyLayout,
  settings: ExportSettings,
  options: ExportTaskOptions = {},
): Promise<ExportResult> {
  const limits = options.limits ?? detectRasterLimits();
  let plan = computeExportPlan(layout, settings, limits);
  if (layout.empty) throw new Error(t('client.needPerson'));
  const slug = `${sanitizeFilename(project.name)}-family-tree`;
  const exportedAt = options.exportedAt ?? new Date();

  options.onProgress?.(t('client.preparingFonts'));
  const fontCss = await loadExportFontCss();
  options.onProgress?.(t('client.layingOutPoster'));
  const rendered = renderExportSvg(project, layout, {
    fontCss,
    exportedAt,
    includeChrome: settings.includeChrome,
  });

  if (settings.format === 'svg') {
    return {
      blob: new Blob([rendered.svg], { type: 'image/svg+xml;charset=utf-8' }),
      filename: `${slug}.svg`,
      plan,
    };
  }

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      if (plan.format === 'png') {
        options.onProgress?.(
          attempt === 0
            ? t('client.renderingImage')
            : t('client.renderingSaferSize', { attempt: attempt + 1 }),
        );
        const canvas = await drawSvgToCanvas(rendered.svg, rendered.width, rendered.height, plan.pixelWidth, plan.pixelHeight);
        try {
          const blob = await canvasToPngBlob(canvas);
          return {
            blob,
            filename: `${slug}.png`,
            plan,
            widthPx: plan.pixelWidth,
            heightPx: plan.pixelHeight,
          };
        } finally {
          canvas.width = 1;
          canvas.height = 1;
        }
      }

      options.onProgress?.(
        attempt === 0
          ? t('client.renderingPosterImage')
          : t('client.renderingSaferSize', { attempt: attempt + 1 }),
      );
      const canvas = await drawSvgToCanvas(rendered.svg, rendered.width, rendered.height, plan.pixelWidth, plan.pixelHeight);
      let dataUrl: string;
      try {
        dataUrl = canvas.toDataURL('image/jpeg', 0.93);
      } finally {
        canvas.width = 1;
        canvas.height = 1;
      }
      if (!dataUrl.startsWith('data:image/jpeg')) throw new Error(t('client.posterEncodeFailed'));
      options.onProgress?.(t('client.buildingPdf'));
      const blob = await buildPdf(dataUrl, plan, project.name);
      return { blob, filename: `${slug}.pdf`, plan, widthPx: plan.pixelWidth, heightPx: plan.pixelHeight };
    } catch (error) {
      lastError = error;
      if (attempt < 3) plan = shrinkPlan(plan, 0.72);
    }
  }
  const detail = lastError instanceof Error ? lastError.message : t('client.unknownError');
  throw new Error(t('client.exportFailed', { detail }));
}

interface SheetMessages {
  raster: string;
  poster: string;
  failure: string;
}

/**
 * Shared pipeline for sheets that draw their own chrome (fan chart, life timeline): SVG goes out
 * untouched, PNG and a single PDF page are rasterised with the browser canvas, shrinking
 * automatically when the requested resolution exceeds what the browser can encode.
 */
async function exportRenderedSheet(
  rendered: { svg: string; width: number; height: number },
  slug: string,
  pdfTitle: string,
  settings: ExportSettings,
  options: ExportTaskOptions,
  messages: SheetMessages,
): Promise<ExportResult> {
  const limits = options.limits ?? detectRasterLimits();
  let plan = computeExportPlan(
    { width: rendered.width, height: rendered.height },
    { format: settings.format, scale: settings.scale, includeChrome: false },
    limits,
  );
  if (settings.format === 'svg') {
    return {
      blob: new Blob([rendered.svg], { type: 'image/svg+xml;charset=utf-8' }),
      filename: `${slug}.svg`,
      plan,
    };
  }

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      if (plan.format === 'png') {
        options.onProgress?.(
          attempt === 0
            ? messages.raster
            : t('client.renderingSaferSize', { attempt: attempt + 1 }),
        );
        const canvas = await drawSvgToCanvas(rendered.svg, rendered.width, rendered.height, plan.pixelWidth, plan.pixelHeight);
        try {
          const blob = await canvasToPngBlob(canvas);
          return {
            blob,
            filename: `${slug}.png`,
            plan,
            widthPx: plan.pixelWidth,
            heightPx: plan.pixelHeight,
          };
        } finally {
          canvas.width = 1;
          canvas.height = 1;
        }
      }

      options.onProgress?.(
        attempt === 0
          ? messages.poster
          : t('client.renderingSaferSize', { attempt: attempt + 1 }),
      );
      const canvas = await drawSvgToCanvas(rendered.svg, rendered.width, rendered.height, plan.pixelWidth, plan.pixelHeight);
      let dataUrl: string;
      try {
        dataUrl = canvas.toDataURL('image/jpeg', 0.93);
      } finally {
        canvas.width = 1;
        canvas.height = 1;
      }
      if (!dataUrl.startsWith('data:image/jpeg')) throw new Error(t('client.sheetEncodeFailed'));
      options.onProgress?.(t('client.buildingPdf'));
      const blob = await buildPdf(dataUrl, plan, pdfTitle);
      return { blob, filename: `${slug}.pdf`, plan, widthPx: plan.pixelWidth, heightPx: plan.pixelHeight };
    } catch (error) {
      lastError = error;
      if (attempt < 3) plan = shrinkPlan(plan, 0.72);
    }
  }
  const detail = lastError instanceof Error ? lastError.message : t('client.unknownError');
  throw new Error(`${messages.failure} (${detail}). ${t('client.exportHint')}`);
}

/**
 * Render an ancestor fan chart as PNG, single-page PDF or SVG. The fan keeps its own header,
 * side legend and footer, so it always fills the whole logical canvas.
 */
export async function exportFanChart(
  data: FanChartData,
  settings: ExportSettings,
  options: ExportTaskOptions = {},
): Promise<ExportResult> {
  const slug = `${sanitizeFilename(data.projectName)}-ancestor-fan-${sanitizeFilename(displayName(data.focus))}`;
  const exportedAt = options.exportedAt ?? new Date();
  options.onProgress?.(t('client.preparingFonts'));
  const fontCss = await loadExportFontCss();
  options.onProgress?.(t('client.drawingFan'));
  const rendered = renderFanChartSvg(data, { fontCss, exportedAt });
  return exportRenderedSheet(rendered, slug, data.projectName, settings, options, {
    raster: t('client.renderingFan'),
    poster: t('client.renderingFanPoster'),
    failure: t('client.fanFailed'),
  });
}

/**
 * Render the full-circle ancestor fan (Mom upper half, Dad lower half) as PNG, single-page PDF
 * or SVG. It keeps its own header, side captions, legend and footer.
 */
export async function exportFullFanChart(
  data: FanChartData,
  settings: ExportSettings,
  options: ExportTaskOptions = {},
): Promise<ExportResult> {
  const slug = `${sanitizeFilename(data.projectName)}-ancestor-circle-${sanitizeFilename(displayName(data.focus))}`;
  const exportedAt = options.exportedAt ?? new Date();
  options.onProgress?.(t('client.preparingFonts'));
  const fontCss = await loadExportFontCss();
  options.onProgress?.(t('client.drawingFan'));
  const rendered = renderFullFanChartSvg(data, { fontCss, exportedAt });
  return exportRenderedSheet(rendered, slug, data.projectName, settings, options, {
    raster: t('client.renderingFan'),
    poster: t('client.renderingFanPoster'),
    failure: t('client.fanFailed'),
  });
}

/**
 * Render the life timeline sheet — one row per person with a recorded birth and/or death year —
 * as PNG, single-page PDF or SVG. The sheet carries its own header, year axis, legend and footer.
 */
export async function exportTimeline(
  project: FamilyProject,
  settings: ExportSettings,
  options: ExportTaskOptions = {},
): Promise<ExportResult> {
  const exportedAt = options.exportedAt ?? new Date();
  const data = buildTimeline(project, { today: exportedAt });
  if (data.entries.length === 0) throw new Error(t('client.timelineNeedDates'));
  const slug = `${sanitizeFilename(project.name)}-life-timeline`;
  options.onProgress?.(t('client.preparingFonts'));
  const fontCss = await loadExportFontCss();
  options.onProgress?.(t('client.drawingTimeline'));
  const rendered = renderTimelineSvg(data, { fontCss, exportedAt });
  return exportRenderedSheet(rendered, slug, project.name, settings, options, {
    raster: t('client.renderingTimeline'),
    poster: t('client.renderingTimelinePoster'),
    failure: t('client.timelineFailed'),
  });
}
