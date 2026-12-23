import type { FamilyProject, Person } from './types';
import { displayName } from './model';
import { formatLongDate, yearOf } from './dates';
import { estimateTextWidth, truncateToWidth } from './render';
import { t, tp } from './i18n';

/** Logical SVG canvas width of the life-timeline sheet (same width as the fan chart / poster). */
export const TIMELINE_WIDTH = 2400;
export const TIMELINE_ROW_HEIGHT = 34;
/** A repeated year axis is inserted before every Nth row so tall sheets stay readable. */
export const TIMELINE_AXIS_ROWS = 24;
/** Space reserved for one repeated axis band. */
const TIMELINE_AXIS_BAND = 28;
/** Y of the first row; the header and the top year axis live above it. */
const TIMELINE_FIRST_ROW = 236;
const TIMELINE_FOOTER = 78;
const TIMELINE_AXIS_Y = 222;
export const TIMELINE_PLOT_LEFT = 640;
export const TIMELINE_PLOT_RIGHT = TIMELINE_WIDTH - 88;
const TIMELINE_LABEL_X = 88;
const TIMELINE_NAME_MAX_WIDTH = 404;
const TIMELINE_YEARS_RIGHT = TIMELINE_PLOT_LEFT - 28;
const TIMELINE_BAR_HEIGHT = 12;
const TIMELINE_DOT_RADIUS = 5.6;
/** Half the side of the square rotated into the diamond that marks a death-only year. */
const TIMELINE_DIAMOND_HALF = 5;
/** Shortest bar drawn, so a one- or two-year life still reads as a bar. */
const TIMELINE_MIN_BAR = 10;
/** Most year labels shown along the axis. */
const TIMELINE_MAX_TICKS = 12;

const PAPER = '#FBF7F0';
const INK = '#2A2520';
const MUTED = '#7C7063';
const LIVING = '#2E8B68';
const DECEASED = '#B4524F';
const GRID = '#E7DBC8';
const GRID_MAJOR = '#D6C3A8';
const SERIF = "'Fraunces Variable', Georgia, 'Times New Roman', serif";
const SANS = "'Manrope Variable', 'Helvetica Neue', Arial, sans-serif";

export interface TimelineEntry {
  person: Person;
  birthYear: number | null;
  deathYear: number | null;
  /** Birth year when known, otherwise the death year; rows are ordered by it. */
  sortYear: number;
  /** Living person with only a birth year: the line runs from birth up to today. */
  ongoing: boolean;
}

export interface TimelineData {
  projectName: string;
  entries: TimelineEntry[];
  totalPeople: number;
  datedPeople: number;
  minYear: number;
  maxYear: number;
  /** Axis bounds (multiples of tickStep). */
  startYear: number;
  endYear: number;
  tickStep: number;
  ticks: number[];
  /** Current year used for the Today marker and for the open end of ongoing lines. */
  todayYear: number;
  /** People with both years recorded (drawn as a rose bar from birth to death). */
  lifespans: number;
  /** Living people with only a birth year (drawn as a green bar from birth to today). */
  ongoing: number;
  /** People with only a birth year who are not ongoing — deceased or born after today (dot). */
  birthOnly: number;
  /** People with only a death year (drawn as a diamond). */
  deathOnly: number;
}

export interface BuildTimelineOptions {
  /** Date used as "today" for ongoing lines and the axis range; defaults to now. */
  today?: Date;
}

export interface RenderTimelineOptions {
  fontCss?: string;
  exportedAt?: Date;
}

export interface RenderedTimeline {
  svg: string;
  width: number;
  height: number;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function num(value: number): string {
  return (Math.round(value * 100) / 100).toString();
}

/** Pick a tidy year step (1, 2, 5, 10, 20, 25, 50, 100, …) giving at most ~12 axis labels. */
function pickTickStep(span: number): number {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
  const target = Math.max(1, span);
  for (const step of steps) {
    if (target / step <= TIMELINE_MAX_TICKS) return step;
  }
  return 2500;
}

/**
 * Collect everyone with at least one usable year (birth and/or death), order them by birth year
 * (death year when no birth is known, then name) and work out a tidy year axis spanning them all.
 */
export function buildTimeline(project: FamilyProject, options: BuildTimelineOptions = {}): TimelineData {
  const todayYear = (options.today ?? new Date()).getFullYear();
  const entries: TimelineEntry[] = [];
  for (const person of project.people) {
    const birthYear = yearOf(person.birthDate);
    const deathYear = yearOf(person.deathDate);
    if (birthYear === null && deathYear === null) continue;
    const ongoing = birthYear !== null && deathYear === null && !person.deceased && birthYear < todayYear;
    entries.push({ person, birthYear, deathYear, sortYear: birthYear ?? (deathYear as number), ongoing });
  }
  entries.sort(
    (a, b) =>
      a.sortYear - b.sortYear ||
      (a.deathYear ?? a.birthYear ?? 0) - (b.deathYear ?? b.birthYear ?? 0) ||
      displayName(a.person).localeCompare(displayName(b.person)) ||
      a.person.id.localeCompare(b.person.id),
  );
  const years = entries.flatMap((entry) =>
    [entry.birthYear, entry.deathYear].filter((year): year is number => year !== null),
  );
  const minYear = years.length > 0 ? Math.min(...years) : 0;
  const maxYear = years.length > 0 ? Math.max(...years) : 0;
  // Ongoing lines run up to today, so the axis has to reach today when any of them exists.
  const hasOngoing = entries.some((entry) => entry.ongoing);
  const axisMaxYear = hasOngoing ? Math.max(maxYear, todayYear) : maxYear;
  const tickStep = years.length > 0 ? pickTickStep(axisMaxYear - minYear) : 0;
  const startYear = years.length > 0 ? Math.floor(minYear / tickStep) * tickStep : 0;
  let endYear = years.length > 0 ? Math.ceil(axisMaxYear / tickStep) * tickStep : 0;
  if (years.length > 0 && endYear <= startYear) endYear = startYear + tickStep;
  const ticks: number[] = [];
  if (years.length > 0) {
    for (let year = startYear; year <= endYear; year += tickStep) ticks.push(year);
  }

  let lifespans = 0;
  let ongoing = 0;
  let birthOnly = 0;
  let deathOnly = 0;
  for (const entry of entries) {
    if (entry.birthYear !== null && entry.deathYear !== null) lifespans += 1;
    else if (entry.ongoing) ongoing += 1;
    else if (entry.birthYear !== null) birthOnly += 1;
    else deathOnly += 1;
  }
  return {
    projectName: project.name,
    entries,
    totalPeople: project.people.length,
    datedPeople: entries.length,
    minYear,
    maxYear,
    startYear,
    endYear,
    tickStep,
    ticks,
    todayYear,
    lifespans,
    ongoing,
    birthOnly,
    deathOnly,
  };
}

/**
 * Summary counts for the sheet subtitle and the export dialog: the non-zero categories joined by
 * middle dots, e.g. "5 lifespans · 30 ongoing" or "3 lifespans · 1 single date".
 */
export function timelineSummaryParts(
  data: Pick<TimelineData, 'lifespans' | 'ongoing' | 'birthOnly' | 'deathOnly'>,
): string {
  const parts: string[] = [];
  if (data.lifespans > 0) parts.push(tp('timeline.lifespan', data.lifespans));
  if (data.ongoing > 0) parts.push(tp('timeline.ongoing', data.ongoing));
  const singles = data.birthOnly + data.deathOnly;
  if (singles > 0) parts.push(tp('timeline.singleDate', singles));
  return parts.join(' · ');
}

/** Y of the top of row `index`; repeated axis bands sit above every 24th row. */
export function timelineRowTop(index: number): number {
  return (
    TIMELINE_FIRST_ROW +
    index * TIMELINE_ROW_HEIGHT +
    Math.floor(index / TIMELINE_AXIS_ROWS) * TIMELINE_AXIS_BAND
  );
}

/** Total SVG height of the timeline sheet for `entryCount` people. */
export function timelineHeight(entryCount: number): number {
  const rows = Math.max(1, entryCount);
  const bands = Math.floor((rows - 1) / TIMELINE_AXIS_ROWS);
  return TIMELINE_FIRST_ROW + rows * TIMELINE_ROW_HEIGHT + bands * TIMELINE_AXIS_BAND + TIMELINE_FOOTER;
}

/** Lifespan text for the years column: "1887 – 1942", "b. 1902" or "† 1951". */
export function timelineYearsLabel(entry: Pick<TimelineEntry, 'birthYear' | 'deathYear'>): string {
  if (entry.birthYear !== null && entry.deathYear !== null) {
    return t('dates.yearsRange', { birth: entry.birthYear, death: entry.deathYear });
  }
  if (entry.birthYear !== null) return t('dates.bornShort', { year: entry.birthYear });
  if (entry.deathYear !== null) return t('dates.diedShort', { year: entry.deathYear });
  return '';
}

/** Fit a single line of text into `maxWidth`, shrinking the font first and truncating after. */
function fitSingleLine(text: string, initialFont: number, minFont: number, maxWidth: number): { text: string; font: number } {
  let font = initialFont;
  while (font > minFont && estimateTextWidth(text, font, 0, 'serif') > maxWidth) font -= 1;
  return { text: truncateToWidth(text, maxWidth, font, 0, 'serif'), font };
}

interface LegendItem {
  /** Width reserved for the sample glyph. */
  width: number;
  draw: (x: number, centerY: number) => string;
  label: string;
}

function renderLegend(plotRight: number): { markup: string; width: number } {
  const measure = (label: string): number => estimateTextWidth(label, 14, 0, 'sans');
  const row1Y = 86;
  const row2Y = 114;
  const gap = 26;
  const text = (x: number, y: number, label: string): string =>
    `<text x="${num(x)}" y="${num(y + 4)}" font-family="${SANS}" font-size="14" font-weight="700" fill="#4C4339">${label}</text>`;

  // Row 1: what each mark means (bar = lifespan, fading green bar = ongoing, dot = birth, diamond = death).
  const shapes: LegendItem[] = [
    {
      width: 34,
      draw: (x, y) => `<rect x="${num(x)}" y="${num(y - 6.5)}" width="34" height="12" rx="6" fill="${DECEASED}"/>`,
      label: t('timeline.legendLifespan'),
    },
    {
      width: 34,
      draw: (x, y) => `<rect x="${num(x)}" y="${num(y - 6.5)}" width="34" height="12" rx="6" fill="url(#timeline-ongoing)"/>`,
      label: t('timeline.legendOngoing'),
    },
    {
      width: 12,
      draw: (x, y) => `<circle cx="${num(x + 6)}" cy="${num(y - 0.5)}" r="${TIMELINE_DOT_RADIUS}" fill="${DECEASED}"/>`,
      label: t('timeline.legendBirthOnly'),
    },
    {
      width: 15,
      draw: (x, y) =>
        `<rect x="${num(x + 7.5 - TIMELINE_DIAMOND_HALF)}" y="${num(y - 0.5 - TIMELINE_DIAMOND_HALF)}" width="${TIMELINE_DIAMOND_HALF * 2}" height="${TIMELINE_DIAMOND_HALF * 2}" rx="1.4" transform="rotate(45 ${num(x + 7.5)} ${num(y - 0.5)})" fill="${DECEASED}"/>`,
      label: t('timeline.legendDeathOnly'),
    },
  ];
  // Row 2: what each colour means (green living, rose deceased).
  const colours: LegendItem[] = [
    {
      width: 12,
      draw: (x, y) => `<circle cx="${num(x + 6)}" cy="${num(y - 0.5)}" r="${TIMELINE_DOT_RADIUS}" fill="${LIVING}"/>`,
      label: t('timeline.legendLiving'),
    },
    {
      width: 12,
      draw: (x, y) => `<circle cx="${num(x + 6)}" cy="${num(y - 0.5)}" r="${TIMELINE_DOT_RADIUS}" fill="${DECEASED}"/>`,
      label: t('timeline.legendDeceased'),
    },
  ];

  const rowWidth = (items: LegendItem[]): number =>
    items.reduce((sum, item) => sum + item.width + 8 + measure(item.label), 0) + gap * (items.length - 1);
  const renderRow = (items: LegendItem[], y: number, width: number): string => {
    let x = plotRight - width;
    let markup = '';
    for (const item of items) {
      markup += item.draw(x, y);
      markup += text(x + item.width + 8, y, item.label);
      x += item.width + 8 + measure(item.label) + gap;
    }
    return markup;
  };

  const row1Width = rowWidth(shapes);
  const row2Width = rowWidth(colours);
  const markup = renderRow(shapes, row1Y, row1Width) + renderRow(colours, row2Y, row2Width);
  return { markup, width: Math.max(row1Width, row2Width) };
}

/**
 * Draw the life timeline: one row per person with a recorded birth and/or death year, on a shared
 * year axis. A single recorded year becomes a dot; a birth and a death year become a bar.
 */
export function renderTimelineSvg(data: TimelineData, options: RenderTimelineOptions = {}): RenderedTimeline {
  const W = TIMELINE_WIDTH;
  const count = data.entries.length;
  const H = timelineHeight(count);
  const defs: string[] = [
    '<pattern id="timeline-dots" width="32" height="32" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.05" fill="#D9CDBB"/></pattern>',
    `<linearGradient id="timeline-ongoing" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${LIVING}"/><stop offset="0.7" stop-color="${LIVING}"/><stop offset="1" stop-color="${LIVING}" stop-opacity="0.4"/></linearGradient>`,
  ];
  const body: string[] = [];
  body.push(`<rect width="${W}" height="${H}" fill="${PAPER}"/>`);
  body.push(`<rect width="${W}" height="${H}" fill="url(#timeline-dots)" opacity="0.5"/>`);

  /* ── Header: eyebrow, title, summary, legend ─────────────────────────────── */
  const legend = renderLegend(TIMELINE_PLOT_RIGHT);
  const titleMaxWidth = TIMELINE_PLOT_RIGHT - legend.width - TIMELINE_LABEL_X - 40;
  const title = fitSingleLine(data.projectName.trim() || t('model.untitledFamily'), 44, 26, titleMaxWidth);
  body.push(
    `<text x="${TIMELINE_LABEL_X}" y="70" font-family="${SANS}" font-size="14" font-weight="800" letter-spacing="3.2" fill="#9A6B45">${escapeXml(t('timeline.eyebrow'))}</text>`,
    `<text x="${TIMELINE_LABEL_X}" y="122" font-family="${SERIF}" font-size="${num(title.font)}" font-weight="600" fill="${INK}">${escapeXml(title.text)}</text>`,
  );
  const summary =
    count === 0
      ? t('timeline.summaryEmpty', { project: data.projectName })
      : t('timeline.summary', {
          people: tp('timeline.people', data.datedPeople),
          total: data.totalPeople,
          min: data.minYear,
          max: data.maxYear,
          parts: timelineSummaryParts(data),
        });
  const subtitle = truncateToWidth(summary, titleMaxWidth, 15, 0, 'sans');
  body.push(
    `<text x="${TIMELINE_LABEL_X}" y="157" font-family="${SANS}" font-size="15" font-weight="500" fill="${MUTED}">${escapeXml(subtitle)}</text>`,
    legend.markup,
  );

  /* ── Empty sheet ──────────────────────────────────────────────────────────── */
  if (count === 0) {
    body.push(
      `<text x="${W / 2}" y="${TIMELINE_FIRST_ROW + 64}" text-anchor="middle" font-family="${SERIF}" font-size="30" font-weight="600" fill="${INK}">${escapeXml(t('timeline.emptyTitle'))}</text>`,
      `<text x="${W / 2}" y="${TIMELINE_FIRST_ROW + 98}" text-anchor="middle" font-family="${SANS}" font-size="16" font-weight="500" fill="${MUTED}">${escapeXml(t('timeline.emptyBody'))}</text>`,
    );
    appendFooter(body, W, H, data.projectName, options.exportedAt ?? new Date());
    return { svg: wrapSvg(defs, body, W, H, options.fontCss, t('timeline.aria')), width: W, height: H };
  }

  const plotSpan = Math.max(1, data.endYear - data.startYear);
  const plotWidth = TIMELINE_PLOT_RIGHT - TIMELINE_PLOT_LEFT;
  const xOf = (year: number): number => TIMELINE_PLOT_LEFT + ((year - data.startYear) / plotSpan) * plotWidth;
  const lastRowBottom = timelineRowTop(count - 1) + TIMELINE_ROW_HEIGHT;

  /* ── Zebra bands behind the rows and year grid ────────────────────────────── */
  for (let index = 0; index < count; index += 1) {
    if (index % 2 === 0) continue;
    body.push(
      `<rect x="76" y="${num(timelineRowTop(index))}" width="${W - 152}" height="${TIMELINE_ROW_HEIGHT}" fill="#F1E8DA" opacity="0.5"/>`,
    );
  }

  /* ── "Today" marker ───────────────────────────────────────────────────────── */
  const todayYear = data.todayYear;
  if (todayYear >= data.startYear && todayYear <= data.endYear) {
    const x = xOf(todayYear);
    body.push(
      `<line x1="${num(x)}" y1="${TIMELINE_AXIS_Y}" x2="${num(x)}" y2="${num(lastRowBottom + 6)}" stroke="#2E6B57" stroke-width="1.6" stroke-dasharray="7 7" opacity="0.5"/>`,
      `<text x="${num(x)}" y="196" text-anchor="middle" font-family="${SANS}" font-size="11.5" font-weight="800" letter-spacing="1.6" fill="#2E6B57">${escapeXml(t('timeline.today'))}</text>`,
    );
  }

  /* ── Year grid and the top axis ───────────────────────────────────────────── */
  const axisTicks = (baseline: number, lineY: number): string => {
    const parts: string[] = [];
    for (const tick of data.ticks) {
      const x = xOf(tick);
      parts.push(
        `<line x1="${num(x)}" y1="${lineY}" x2="${num(x)}" y2="${lineY + 6}" stroke="#B8A68F" stroke-width="1.4"/>`,
        `<text x="${num(x)}" y="${baseline}" text-anchor="middle" font-family="${SANS}" font-size="13.5" font-weight="800" fill="#6B6257">${tick}</text>`,
      );
    }
    return parts.join('');
  };
  for (const tick of data.ticks) {
    const x = xOf(tick);
    const major = tick % 100 === 0 && data.tickStep < 100;
    body.push(
      `<line x1="${num(x)}" y1="${TIMELINE_AXIS_Y}" x2="${num(x)}" y2="${num(lastRowBottom)}" stroke="${major ? GRID_MAJOR : GRID}" stroke-width="${major ? 1.7 : 1.2}"/>`,
    );
  }
  body.push(
    `<line x1="${TIMELINE_PLOT_LEFT}" y1="${TIMELINE_AXIS_Y}" x2="${TIMELINE_PLOT_RIGHT}" y2="${TIMELINE_AXIS_Y}" stroke="#C8B59C" stroke-width="1.6"/>`,
    axisTicks(212, TIMELINE_AXIS_Y),
  );

  /* ── Rows: names, years, bars and dots ────────────────────────────────────── */
  const marks: string[] = [];
  data.entries.forEach((entry, index) => {
    const top = timelineRowTop(index);
    const mid = top + TIMELINE_ROW_HEIGHT / 2;
    const person = entry.person;
    const name = truncateToWidth(displayName(person), TIMELINE_NAME_MAX_WIDTH, 16.5, 0, 'serif');
    const years = timelineYearsLabel(entry);
    body.push(
      `<text x="${TIMELINE_LABEL_X}" y="${num(mid + 5.6)}" font-family="${SERIF}" font-size="16.5" font-weight="600" fill="${INK}">${escapeXml(name)}</text>`,
      `<text x="${TIMELINE_YEARS_RIGHT}" y="${num(mid + 4.4)}" text-anchor="end" font-family="${SANS}" font-size="12.5" font-weight="600" fill="${MUTED}">${escapeXml(years)}</text>`,
    );
    const color = person.deceased ? DECEASED : LIVING;
    const title = `${escapeXml(displayName(person))} · ${escapeXml(years)}`;
    const birthDot = (year: number): string =>
      `<circle cx="${num(xOf(year))}" cy="${num(mid)}" r="${TIMELINE_DOT_RADIUS}" fill="${color}" stroke="${PAPER}" stroke-width="1.5" data-timeline-kind="point" data-point-kind="birth" data-person-id="${escapeXml(person.id)}"><title>${title}</title></circle>`;
    const deathDiamond = (year: number): string => {
      const cx = xOf(year);
      const half = TIMELINE_DIAMOND_HALF;
      return `<rect x="${num(cx - half)}" y="${num(mid - half)}" width="${num(half * 2)}" height="${num(half * 2)}" rx="1.4" transform="rotate(45 ${num(cx)} ${num(mid)})" fill="${color}" stroke="${PAPER}" stroke-width="1.5" data-timeline-kind="point" data-point-kind="death" data-person-id="${escapeXml(person.id)}"><title>${title}</title></rect>`;
    };
    const bar = (fromYear: number, toYear: number, kind: 'bar' | 'ongoing'): string => {
      let x1 = xOf(fromYear);
      let x2 = xOf(toYear);
      if (x2 - x1 < TIMELINE_MIN_BAR) {
        const center = (x1 + x2) / 2;
        x1 = center - TIMELINE_MIN_BAR / 2;
        x2 = center + TIMELINE_MIN_BAR / 2;
      }
      const fill = kind === 'ongoing' ? 'url(#timeline-ongoing)' : DECEASED;
      return `<rect x="${num(x1)}" y="${num(mid - TIMELINE_BAR_HEIGHT / 2)}" width="${num(x2 - x1)}" height="${TIMELINE_BAR_HEIGHT}" rx="${TIMELINE_BAR_HEIGHT / 2}" fill="${fill}" data-timeline-kind="${kind}" data-person-id="${escapeXml(person.id)}"><title>${title}</title></rect>`;
    };
    if (entry.birthYear !== null && entry.deathYear !== null) {
      const from = Math.min(entry.birthYear, entry.deathYear);
      const to = Math.max(entry.birthYear, entry.deathYear);
      // A birth and a death year become one rose bar; a single year for both stays a birth dot.
      marks.push(to > from ? bar(from, to, 'bar') : birthDot(entry.birthYear));
      return;
    }
    if (entry.ongoing) {
      // Living with only a birth year: the green line runs from birth up to today.
      marks.push(bar(entry.birthYear as number, data.todayYear, 'ongoing'));
      return;
    }
    if (entry.birthYear !== null) {
      marks.push(birthDot(entry.birthYear));
      return;
    }
    // Only a death year is known: a diamond so it cannot be mistaken for a birth dot.
    marks.push(deathDiamond(entry.deathYear as number));
  });

  /* ── Repeated axis bands so tall sheets stay readable ─────────────────────── */
  const bands = Math.floor((count - 1) / TIMELINE_AXIS_ROWS);
  for (let band = 1; band <= bands; band += 1) {
    const rowStart = timelineRowTop(band * TIMELINE_AXIS_ROWS);
    const bandTop = rowStart - TIMELINE_AXIS_BAND;
    const lineY = rowStart - 7;
    body.push(
      `<rect x="76" y="${num(bandTop)}" width="${W - 152}" height="${TIMELINE_AXIS_BAND}" fill="${PAPER}"/>`,
      `<line x1="${TIMELINE_PLOT_LEFT}" y1="${num(lineY)}" x2="${TIMELINE_PLOT_RIGHT}" y2="${num(lineY)}" stroke="#C8B59C" stroke-width="1.4"/>`,
      axisTicks(lineY - 10, lineY),
    );
    for (const tick of data.ticks) {
      const x = xOf(tick);
      body.push(
        `<line x1="${num(x)}" y1="${num(lineY)}" x2="${num(x)}" y2="${num(rowStart)}" stroke="${GRID}" stroke-width="1.2"/>`,
      );
    }
  }

  body.push(marks.join(''));
  appendFooter(body, W, H, data.projectName, options.exportedAt ?? new Date());
  return { svg: wrapSvg(defs, body, W, H, options.fontCss, t('timeline.aria')), width: W, height: H };
}

function appendFooter(body: string[], W: number, H: number, projectName: string, exportedAt: Date): void {
  body.push(
    `<line x1="88" y1="${H - 64}" x2="${W - 88}" y2="${H - 64}" stroke="#E4D7C6" stroke-width="1.5"/>`,
    `<text x="88" y="${H - 31}" font-family="${SANS}" font-size="13" font-weight="600" fill="#8B7E6F">Rootline · ${escapeXml(projectName)}</text>`,
    `<text x="${W - 88}" y="${H - 31}" text-anchor="end" font-family="${SANS}" font-size="13" font-weight="600" fill="#8B7E6F">${escapeXml(t('client.exportedOn', { date: formatLongDate(exportedAt) }))}</text>`,
  );
}

function wrapSvg(
  defs: string[],
  body: string[],
  W: number,
  H: number,
  fontCss: string | undefined,
  label: string,
): string {
  const fontStyle = fontCss ? `<style>${fontCss}</style>` : '';
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeXml(label)}">`,
    `<defs>${fontStyle}${defs.join('')}</defs>`,
    body.join('\n'),
    '</svg>',
  ].join('\n');
}
