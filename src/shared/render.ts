import type { FamilyProject, Gender, Person } from './types';
import { GENDER_LABELS } from './types';
import { t, tp } from './i18n';
import {
  BOTTOM_PAD,
  CARD_H,
  CARD_W,
  PAGE_PAD_X,
  TOP_PAD,
  type FamilyLayout,
  type LayoutPerson,
  type LayoutUnion,
} from './layout';
import {
  cardLifespan,
  formatLongDate,
  lifespanText,
} from './dates';
import { displayName, initialsOf } from './model';
import type { FamilyToggle } from './collapse';

/** Poster chrome dimensions, shared with the export planner in the UI. */
export const EXPORT_HEADER_HEIGHT = 142;
export const EXPORT_FOOTER_HEIGHT = 48;
export const EXPORT_MIN_WIDTH = 1120;

/* ───────────────────────────── palette & helpers ───────────────────────────── */

const INK = '#1E2B27';
const CONNECTOR = '#AA9D8B';

const STATUS = {
  living: { main: '#2E8B68', ink: '#1E6B4F', soft: '#EAF6F0', border: '#C9E5D6', to: '#EFF9F3' },
  deceased: { main: '#B4524F', ink: '#8E3C3A', soft: '#FBEEEB', border: '#EDD4CF', to: '#FBF2F0' },
} as const;

const GENDER_COLOR: Record<Gender, string> = {
  female: '#B45F81',
  male: '#4C7CA1',
};

const GENDER_SYMBOL: Record<Gender, string> = {
  female: '♀',
  male: '♂',
};

const SERIF = `'Fraunces Variable', Georgia, 'Times New Roman', serif`;
const SANS = `'Manrope Variable', 'Helvetica Neue', Arial, sans-serif`;
const SYMBOL_FONT = `'Manrope Variable', 'Segoe UI Symbol', 'Apple Symbols', 'DejaVu Sans', sans-serif`;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type FontKind = 'serif' | 'sans';

/** Approximate rendered width; intentionally errs on the wide side so text never collides. */
export function estimateTextWidth(
  text: string,
  fontSize: number,
  letterSpacing = 0,
  kind: FontKind = 'sans',
): number {
  let width = 0;
  const chars = Array.from(text);
  for (const ch of chars) {
    let ratio: number;
    if (ch === ' ') ratio = 0.28;
    else if ("iljtfrI1.,:;'!|".includes(ch)) ratio = 0.35;
    else if ('mwMW'.includes(ch)) ratio = kind === 'serif' ? 0.94 : 0.9;
    else if (/[A-Z]/.test(ch)) ratio = kind === 'serif' ? 0.69 : 0.73;
    else if (/[0-9]/.test(ch)) ratio = 0.6;
    else if (/[a-z]/.test(ch)) ratio = kind === 'serif' ? 0.51 : 0.57;
    else if (/[\u00C0-\u024F]/.test(ch)) ratio = kind === 'serif' ? 0.6 : 0.62;
    else ratio = 0.7;
    width += ratio * fontSize + letterSpacing;
  }
  return width;
}

/** Shorten text with an ellipsis so it fits `maxWidth`. */
export function truncateToWidth(
  text: string,
  maxWidth: number,
  fontSize: number,
  letterSpacing = 0,
  kind: FontKind = 'sans',
): string {
  if (estimateTextWidth(text, fontSize, letterSpacing, kind) <= maxWidth) return text;
  const chars = Array.from(text);
  const ellipsis = '…';
  while (chars.length > 0) {
    chars.pop();
    const candidate = `${chars.join('').trimEnd()}${ellipsis}`;
    if (estimateTextWidth(candidate, fontSize, letterSpacing, kind) <= maxWidth) return candidate;
  }
  return ellipsis;
}

/* ───────────────────────────── style & defs ────────────────────────────────── */

const TREE_STYLE = `
.rl-given{font-family:${SERIF};font-weight:600;font-size:18px;letter-spacing:-.15px}
.rl-family{font-family:${SANS};font-weight:700;font-size:9.5px;letter-spacing:1.35px}
.rl-meta{font-family:${SANS};font-weight:600;font-size:11.5px;letter-spacing:.1px}
.rl-initials{font-family:${SERIF};font-weight:600;font-size:19px}
.rl-symbol{font-family:${SYMBOL_FONT};font-weight:700;font-size:10.5px}
.rl-title{font-family:${SERIF};font-weight:600;letter-spacing:-.45px}
.rl-eyebrow{font-family:${SANS};font-weight:700;font-size:10px;letter-spacing:2.1px;fill:#A47A45}
.rl-subtitle{font-family:${SANS};font-weight:500;font-size:13px;fill:#6B6F66}
.rl-legend{font-family:${SANS};font-weight:600;font-size:11.5px;fill:#4F5A54}
.rl-footer{font-family:${SANS};font-weight:600;font-size:11px;fill:#8A7E6C}
.rl-union{pointer-events:none;transition:stroke .15s ease,stroke-width .15s ease}
.rl-union-hit{stroke:transparent;stroke-width:16;fill:none;pointer-events:stroke;cursor:pointer}
.rl-union-hit:hover ~ .rl-union{stroke:#B5854B;stroke-width:2.6}
.rl-union--selected{stroke:#B5854B;stroke-width:3.2}
.rl-union-halo{stroke:#FFF8E8;stroke-width:7;stroke-opacity:.9;fill:none;pointer-events:none}
.rl-link-end-ring{pointer-events:none}
.rl-family-toggle{cursor:pointer}
.rl-toggle-bg{fill:#FFFDF9;stroke:#D9CDB9;stroke-width:1.2;transition:fill .15s ease,stroke .15s ease}
.rl-toggle-glyph{stroke:#6F766F;stroke-width:1.9;stroke-linecap:round;fill:none;transition:stroke .15s ease}
.rl-toggle-text{font-family:${SANS};font-weight:800;font-size:11.5px;letter-spacing:.2px;fill:#8A4F1F}
.rl-family-toggle:hover .rl-toggle-bg{fill:#FFF4E2;stroke:#B5854B}
.rl-family-toggle:hover .rl-toggle-glyph{stroke:#8A4F1F}
.rl-family-toggle--collapsed .rl-toggle-bg{fill:#FFFFFF;stroke:#B5854B;stroke-width:1.4}
.rl-family-toggle--collapsed:hover .rl-toggle-bg{fill:#FFF4E2}
`;

function treeDefs(prefix: string, people: Person[]): string {
  const clips: string[] = [];
  people.forEach((person, index) => {
    if (!person.photo) return;
    clips.push(
      `<clipPath id="${prefix}-clip-${index}"><circle cx="47.5" cy="48" r="25.5"/></clipPath>`,
    );
  });
  return `
  <linearGradient id="${prefix}-card-living" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#EDF8F2"/>
  </linearGradient>
  <linearGradient id="${prefix}-card-deceased" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#FAF0ED"/>
  </linearGradient>
  <filter id="${prefix}-shadow" x="-18%" y="-22%" width="136%" height="158%" color-interpolation-filters="sRGB">
    <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#3A2E20" flood-opacity="0.10"/>
  </filter>
  ${clips.join('')}`;
}

/* ───────────────────────────── connectors ──────────────────────────────────── */

function renderUnion(union: LayoutUnion, interactive: boolean, selected: boolean): string {
  if (!union.connectorPath) return '';
  const highlighted = interactive && selected;
  const hit = interactive
    ? `<path class="rl-union-hit" data-union-id="${escapeXml(union.id)}" d="${union.connectorPath}"/>`
    : '';
  const halo = highlighted ? `<path class="rl-union-halo" d="${union.connectorPath}"/>` : '';
  const className = `rl-union${highlighted ? ' rl-union--selected' : ''}`;
  return `${hit}${halo}<path class="${className}" data-union-id="${escapeXml(union.id)}" d="${union.connectorPath}"/>`;
}

/* ───────────────────────────── fold controls ────────────────────────────────── */

/** Small "−" button (or "+N hidden" pill once folded) on the stem below a parent couple. */
function renderFamilyToggle(toggle: FamilyToggle): string {
  const key = escapeXml(toggle.key);
  const label = escapeXml(toggle.title);
  const transform = `translate(${toggle.x.toFixed(2)} ${toggle.y.toFixed(2)})`;
  if (toggle.collapsed) {
    const text = `+${toggle.hiddenCount}`;
    const width = Math.max(34, estimateTextWidth(text, 11.5, 0.2, 'sans') + 22);
    return `<g class="rl-family-toggle rl-family-toggle--collapsed" data-action="toggle-family" data-family-key="${key}" data-collapsed="true" role="button" aria-label="${label}" transform="${transform}">
      <title>${label}</title>
      <rect class="rl-toggle-bg" x="${(-width / 2).toFixed(2)}" y="-10" width="${width.toFixed(2)}" height="20" rx="10"/>
      <text class="rl-toggle-text" x="0" y="4" text-anchor="middle">${escapeXml(text)}</text>
    </g>`;
  }
  return `<g class="rl-family-toggle rl-family-toggle--open" data-action="toggle-family" data-family-key="${key}" data-collapsed="false" role="button" aria-label="${label}" transform="${transform}">
      <title>${label}</title>
      <circle class="rl-toggle-bg" cx="0" cy="0" r="9.5"/>
      <path class="rl-toggle-glyph" d="M -4 0 L 4 0"/>
    </g>`;
}


/* ───────────────────────────── cards ───────────────────────────────────────── */

interface CardOptions {
  interactive: boolean;
  selected: boolean;
  linkEndpoint: boolean;
  prefix: string;
  clipIndex: number;
  maxTextWidth: number;
}

function renderCard(person: Person, layoutPerson: LayoutPerson, options: CardOptions): string {
  const status = person.deceased ? STATUS.deceased : STATUS.living;
  const genderColor = GENDER_COLOR[person.gender];
  const givenRaw = person.givenName.trim();
  const familyRaw = person.familyName.trim();
  const primaryRaw = givenRaw || familyRaw || t('model.unnamed');
  const secondaryRaw = givenRaw && familyRaw && givenRaw !== familyRaw ? familyRaw.toUpperCase() : '';

  const primary = escapeXml(truncateToWidth(primaryRaw, options.maxTextWidth, 18, -0.15, 'serif'));
  const secondary = escapeXml(truncateToWidth(secondaryRaw, options.maxTextWidth, 9.5, 1.35, 'sans'));
  const metaRaw = cardLifespan(person);
  const meta = escapeXml(truncateToWidth(metaRaw, options.maxTextWidth - 14, 11.5, 0.1, 'sans'));
  const fullName = displayName(person);
  const title = `${fullName} · ${lifespanText(person)}`;

  const photo = Boolean(person.photo);
  const avatar = photo
    ? `<circle cx="47.5" cy="48" r="25.5" fill="${status.soft}"/><image href="${escapeXml(person.photo)}" x="22" y="22.5" width="51" height="51" preserveAspectRatio="xMidYMid slice" clip-path="url(#${options.prefix}-clip-${options.clipIndex})"/>`
    : `<circle cx="47.5" cy="48" r="25.5" fill="${status.soft}" stroke="${status.border}" stroke-width="1"/><text class="rl-initials" x="47.5" y="55" text-anchor="middle" fill="${status.ink}">${escapeXml(initialsOf(person))}</text>`;

  const selectedRing = options.selected
    ? `<rect class="rl-select-ring" x="-5.5" y="-5.5" width="${CARD_W + 11}" height="${CARD_H + 11}" rx="22.5" fill="none" stroke="#1F3D34" stroke-width="2.4"/>`
    : '';
  const linkEndpointRing = options.linkEndpoint
    ? `<rect class="rl-link-end-ring" x="-4" y="-4" width="${CARD_W + 8}" height="${CARD_H + 8}" rx="21" fill="none" stroke="#B5854B" stroke-width="2.4"/>`
    : '';

  const menu = options.interactive
    ? `<g class="rl-quick-menu" data-action="menu" data-person-id="${escapeXml(person.id)}">
        <circle cx="${CARD_W - 5}" cy="5" r="16" fill="#FFFFFF" fill-opacity="0"/>
        <circle cx="${CARD_W - 5}" cy="5" r="10.5" fill="#FFFDF9" stroke="#DED4C5" stroke-width="1"/>
        <circle cx="${CARD_W - 8.5}" cy="5" r="1.25" fill="#6F766F"/>
        <circle cx="${CARD_W - 5}" cy="5" r="1.25" fill="#6F766F"/>
        <circle cx="${CARD_W - 1.5}" cy="5" r="1.25" fill="#6F766F"/>
      </g>`
    : '';

  const classes = ['rl-node', person.deceased ? 'rl-node--deceased' : 'rl-node--living'];
  if (options.selected) classes.push('rl-node--selected');

  return `
  <g class="${classes.join(' ')}" data-person-id="${escapeXml(person.id)}" transform="translate(${layoutPerson.x.toFixed(2)} ${layoutPerson.y.toFixed(2)})">
    <title>${escapeXml(title)}</title>
    ${linkEndpointRing}
    ${selectedRing}
    <rect class="rl-card" width="${CARD_W}" height="${CARD_H}" rx="18" fill="url(#${options.prefix}-card-${person.deceased ? 'deceased' : 'living'})" stroke="${status.border}" stroke-width="1" filter="url(#${options.prefix}-shadow)"/>
    <rect x="2" y="22" width="4.5" height="52" rx="2.25" fill="${status.main}"/>
    ${avatar}
    <circle cx="67" cy="67" r="9.3" fill="#FFFFFF" stroke="${genderColor}" stroke-width="1.4"/>
    <text class="rl-symbol" x="67" y="70.7" text-anchor="middle" fill="${genderColor}">${GENDER_SYMBOL[person.gender] ?? '?'}</text>
    <text class="rl-given" x="85.5" y="36.5" fill="${INK}">${primary}</text>
    <text class="rl-family" x="85.5" y="54.5" fill="#7A7F77">${secondary}</text>
    <circle cx="89.7" cy="75.3" r="3.1" fill="${status.main}"/>
    <text class="rl-meta" x="98" y="79.3" fill="${person.deceased ? status.ink : '#4C5A54'}">${meta}</text>
    ${menu}
  </g>`;
}

/* ───────────────────────────── tree parts ──────────────────────────────────── */

export interface TreeRenderOptions {
  /** Adds the little ••• quick-action button to cards and clickable connector hit areas (app only). */
  interactive?: boolean;
  /** Selected card ring; also highlights every connector this person belongs to. */
  selectedId?: string | null;
  /** Highlights one connector and rings the cards at both ends of that relationship. */
  selectedUnionId?: string | null;
  idPrefix?: string;
  /** Fold buttons under parent families (editor only; exports never include them). */
  familyToggles?: FamilyToggle[];
}

interface TreeParts {
  defs: string;
  body: string;
  style: string;
}

function renderTreeParts(project: FamilyProject, layout: FamilyLayout, options: TreeRenderOptions): TreeParts {
  const prefix = options.idPrefix ?? 'rl';
  const interactive = options.interactive ?? false;
  const byId = new Map(project.people.map((p) => [p.id, p]));
  const clipIndex = new Map(project.people.map((p, i) => [p.id, i]));
  const maxTextWidth = interactive ? 124 : 136;

  const selectedUnion = interactive && options.selectedUnionId
    ? layout.unions.find((union) => union.id === options.selectedUnionId)
    : undefined;
  const highlightedUnionIds = new Set<string>();
  const linkEndpoints = new Set<string>();
  if (selectedUnion) {
    highlightedUnionIds.add(selectedUnion.id);
    for (const id of selectedUnion.partners) linkEndpoints.add(id);
    for (const id of selectedUnion.children) linkEndpoints.add(id);
  } else if (interactive && options.selectedId) {
    // A selected person lights up every connection they take part in: the unions where they are
    // a child (their parents) and where they are a partner (their spouse / their children).
    const personId = options.selectedId;
    for (const union of layout.unions) {
      if (union.partners.includes(personId) || union.children.includes(personId)) {
        highlightedUnionIds.add(union.id);
      }
    }
  }
  const connectors = layout.unions
    .map((union) => renderUnion(union, interactive, highlightedUnionIds.has(union.id)))
    .join('');
  const toggles = interactive && options.familyToggles?.length
    ? `<g class="rl-toggles">${options.familyToggles.map(renderFamilyToggle).join('')}</g>`
    : '';
  const cards = [...layout.people.values()]
    .map((lp) => {
      const person = byId.get(lp.id);
      if (!person) return '';
      return renderCard(person, lp, {
        interactive,
        selected: options.selectedId === person.id,
        linkEndpoint: linkEndpoints.has(person.id),
        prefix,
        clipIndex: clipIndex.get(person.id) ?? 0,
        maxTextWidth,
      });
    })
    .join('');

  return {
    defs: treeDefs(prefix, project.people),
    body: `
  <g class="rl-connectors" fill="none" stroke="${CONNECTOR}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${connectors}</g>
  <g class="rl-nodes">${cards}</g>
  ${toggles}`,
    style: TREE_STYLE,
  };
}

/** Inline, transparent-background SVG used by the editor canvas. */
export function renderTreeSvg(project: FamilyProject, layout: FamilyLayout, options: TreeRenderOptions = {}): string {
  if (layout.empty || layout.people.size === 0 || project.people.length === 0) return '';
  const prefix = options.idPrefix ?? 'rl';
  const parts = renderTreeParts(project, layout, { ...options, idPrefix: prefix });
  return `<svg xmlns="http://www.w3.org/2000/svg" class="tree-svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" role="img" aria-label="${escapeXml(`${project.name} family tree`)}"><defs>${parts.defs}</defs><style>${parts.style}</style>${parts.body}</svg>`;
}

/* ───────────────────────────── export poster ───────────────────────────────── */

export interface ExportSvgOptions {
  /** Embedded @font-face CSS so exported files render identically everywhere. */
  fontCss?: string;
  exportedAt?: Date;
  includeChrome?: boolean;
  /** Leave the paper background and dot texture out (PNG and PDF tree exports). */
  transparentBackground?: boolean;
  /** Crop the layout's outer page padding so the tree fills the full canvas. */
  cropToContent?: boolean;
  minWidth?: number;
  idPrefix?: string;
}

export interface ExportSvgResult {
  svg: string;
  width: number;
  height: number;
  headerHeight: number;
  footerHeight: number;
  treeOffsetX: number;
  treeOffsetY: number;
}

function renderLegend(W: number): { markup: string; width: number } {
  const right = W - 64;
  const row1Y = 57;
  const row2Y = 84;
  const statusEntries = [
    { label: t('render.legendLiving'), color: STATUS.living.main },
    { label: t('render.legendDeceased'), color: STATUS.deceased.main },
  ];
  const genderEntries: Array<{ label: string; gender: Gender }> = [
    { label: t('render.legendFemale'), gender: 'female' },
    { label: t('render.legendMale'), gender: 'male' },
  ];
  const measure = (label: string) => estimateTextWidth(label, 11.5, 0, 'sans');
  const row1Width =
    statusEntries.reduce((sum, e) => sum + 9 + 6 + measure(e.label), 0) + 16 * (statusEntries.length - 1);
  const row2Width =
    genderEntries.reduce((sum, e) => sum + 16 + 5 + measure(e.label), 0) + 16 * (genderEntries.length - 1);

  let markup = '';
  let x = right - row1Width;
  for (const entry of statusEntries) {
    markup += `<circle cx="${(x + 4.5).toFixed(1)}" cy="${row1Y}" r="4.3" fill="${entry.color}"/>`;
    markup += `<text class="rl-legend" x="${(x + 15).toFixed(1)}" y="${row1Y + 4}">${escapeXml(entry.label)}</text>`;
    x += 9 + 6 + measure(entry.label) + 16;
  }
  x = right - row2Width;
  for (const entry of genderEntries) {
    const color = GENDER_COLOR[entry.gender];
    markup += `<circle cx="${(x + 8).toFixed(1)}" cy="${row2Y}" r="8" fill="#FFFFFF" stroke="${color}" stroke-width="1.3"/>`;
    markup += `<text class="rl-symbol" x="${(x + 8).toFixed(1)}" y="${row2Y + 3.6}" text-anchor="middle" fill="${color}" font-size="9.5">${GENDER_SYMBOL[entry.gender]}</text>`;
    markup += `<text class="rl-legend" x="${(x + 21).toFixed(1)}" y="${row2Y + 4}">${escapeXml(entry.label)}</text>`;
    x += 16 + 5 + measure(entry.label) + 16;
  }
  return { markup, width: Math.max(row1Width, row2Width) };
}

/**
 * Full poster SVG: paper background, title, legend, tree and footer.
 * Everything is self-contained (fonts, photos) so it rasterises cleanly in any browser.
 */
export function renderExportSvg(
  project: FamilyProject,
  layout: FamilyLayout,
  options: ExportSvgOptions = {},
): ExportSvgResult {
  const includeChrome = options.includeChrome ?? true;
  const transparentBackground = options.transparentBackground ?? false;
  const cropToContent = options.cropToContent ?? false;
  const exportedAt = options.exportedAt ?? new Date();
  const prefix = options.idPrefix ?? 'rl';
  const parts = renderTreeParts(project, layout, { interactive: false, idPrefix: prefix });

  const headerHeight = includeChrome ? EXPORT_HEADER_HEIGHT : 0;
  const footerHeight = includeChrome ? EXPORT_FOOTER_HEIGHT : 0;
  const contentWidth = Math.max(1, layout.width - PAGE_PAD_X * 2);
  const contentHeight = Math.max(1, layout.height - TOP_PAD - BOTTOM_PAD);
  const width = cropToContent
    ? contentWidth
    : includeChrome
      ? Math.max(layout.width, options.minWidth ?? EXPORT_MIN_WIDTH)
      : layout.width;
  const height = cropToContent
    ? contentHeight
    : includeChrome
      ? layout.height + headerHeight + footerHeight
      : layout.height;
  const treeOffsetX = cropToContent
    ? -PAGE_PAD_X
    : includeChrome
      ? Math.floor((width - layout.width) / 2)
      : 0;
  const treeOffsetY = cropToContent ? -TOP_PAD : headerHeight;

  const living = project.people.filter((p) => !p.deceased).length;
  const deceased = project.people.length - living;
  const generations = Math.max(1, layout.maxLevel + 1);
  const subtitle = t('render.subtitle', {
    people: tp('render.people', project.people.length),
    generations: tp('render.generations', generations),
    living: tp('render.living', living),
    deceased: tp('render.deceased', deceased),
  });

  const extraDefs = transparentBackground
    ? ''
    : `
  <linearGradient id="${prefix}-paper" x1="0" y1="0" x2="0.35" y2="1">
    <stop offset="0" stop-color="#FCF9F4"/><stop offset="0.55" stop-color="#F8F4EC"/><stop offset="1" stop-color="#F3EDE3"/>
  </linearGradient>${
    includeChrome
      ? `
  <pattern id="${prefix}-dots" width="26" height="26" patternUnits="userSpaceOnUse">
    <circle cx="1.6" cy="1.6" r="1.15" fill="#D7CDBD" fill-opacity="0.55"/>
  </pattern>`
      : ''
  }`;

  const paperLayer = transparentBackground
    ? ''
    : `
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#${prefix}-paper)"/>
  <rect x="0" y="0" width="${width}" height="${height}" fill="url(#${prefix}-dots)"/>`;

  let chrome = '';
  if (includeChrome) {
    const legend = renderLegend(width);
    const titleX = 126;
    const titleMaxWidth = Math.max(180, width - titleX - 64 - legend.width - 36);
    const title = escapeXml(truncateToWidth(project.name.trim() || t('model.untitledFamily'), titleMaxWidth, 38, -0.45, 'serif'));

    chrome = `${paperLayer}
  <rect x="18" y="18" width="${width - 36}" height="${height - 36}" rx="20" fill="none" stroke="#D9CEBD" stroke-width="1" opacity="0.8"/>
  <g class="rl-brandmark">
    <circle cx="88" cy="60" r="23" fill="#1F3A32"/>
    <path d="M88 54 L88 60 M80 60 L96 60 M80 60 L80 66 M96 60 L96 66" fill="none" stroke="#F5EFE4" stroke-width="1.7" stroke-linecap="round"/>
    <circle cx="88" cy="51.5" r="3.1" fill="#EAC58B"/>
    <circle cx="80" cy="68.5" r="3.1" fill="#F5EFE4"/>
    <circle cx="96" cy="68.5" r="3.1" fill="#F5EFE4"/>
  </g>
  <text class="rl-eyebrow" x="${titleX}" y="47">${escapeXml(t('render.eyebrow'))}</text>
  <text class="rl-title" x="${titleX}" y="83" font-size="38" fill="#1D2B26">${title}</text>
  <text class="rl-subtitle" x="${titleX}" y="108">${escapeXml(subtitle)}</text>
  ${legend.markup}
  <line x1="64" y1="128" x2="${width - 64}" y2="128" stroke="#DED4C4" stroke-width="1"/>
  <line x1="64" y1="${height - 45}" x2="${width - 64}" y2="${height - 45}" stroke="#DED4C4" stroke-width="1"/>
  <text class="rl-footer" x="64" y="${height - 20}">${escapeXml(t('render.footerDrawn'))}</text>
  <text class="rl-footer" x="${width - 64}" y="${height - 20}" text-anchor="end">${escapeXml(t('client.exportedOn', { date: formatLongDate(exportedAt) }))}</text>`;
  } else {
    chrome = paperLayer;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>${extraDefs}${parts.defs}</defs>
  <style>${options.fontCss ?? ''}${parts.style}</style>
  ${chrome}
  <g transform="translate(${treeOffsetX} ${treeOffsetY})">${parts.body}</g>
</svg>`;

  return { svg, width, height, headerHeight, footerHeight, treeOffsetX, treeOffsetY };
}

/** Tiny human-readable legend labels used by UI hints. */
export const GENDER_LEGEND = (Object.keys(GENDER_LABELS) as Gender[]).map((gender) => ({
  gender,
  label: GENDER_LABELS[gender],
  symbol: GENDER_SYMBOL[gender],
  color: GENDER_COLOR[gender],
}));