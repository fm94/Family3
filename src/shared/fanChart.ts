import type { FamilyProject, Person } from './types';
import { displayName, initialsOf } from './model';
import { formatLongDate, yearOf } from './dates';
import { t, tp } from './i18n';

/** Logical SVG canvas for an ancestor fan chart; export scales multiply this size. */
export const FAN_CHART_WIDTH = 2400;
export const FAN_CHART_HEIGHT = 1720;
export const FAN_MAX_GENERATIONS = 9;

export type FanGenerationsOption = 'all' | number;

export interface FanChartData {
  focus: Person;
  projectName: string;
  /** Actual number of generations drawn (0 when no parents are recorded). */
  generations: number;
  /** Deepest ancestor depth available in the data (capped for display). */
  availableGenerations: number;
  /** True when the fan stops before the deepest available branch. */
  truncated: boolean;
  totalAncestors: number;
  /** Dashed placeholder slots for ancestors not recorded in the tree. */
  unknownSlots: number;
  /** slots[g - 1][slotIndex] is the ancestor at generation g (1-based), or null. */
  slots: Array<Array<Person | null>>;
}

export interface BuildAncestorFanOptions {
  generations?: FanGenerationsOption;
}

interface Parents {
  father: Person | null;
  mother: Person | null;
}

function clampGenerations(value: number): number {
  if (!Number.isFinite(value)) return FAN_MAX_GENERATIONS;
  return Math.max(1, Math.min(FAN_MAX_GENERATIONS, Math.round(value)));
}

function parentMap(project: FamilyProject): Map<string, Person[]> {
  const byId = new Map(project.people.map((person) => [person.id, person]));
  const parentIds = new Map<string, string[]>();
  for (const union of project.unions) {
    for (const childId of union.children) {
      if (!byId.has(childId)) continue;
      const list = parentIds.get(childId) ?? [];
      for (const partnerId of union.partners) {
        if (partnerId === childId || !byId.has(partnerId)) continue;
        if (!list.includes(partnerId)) list.push(partnerId);
      }
      parentIds.set(childId, list);
    }
  }
  const byPerson = new Map<string, Person[]>();
  for (const [childId, ids] of parentIds) {
    byPerson.set(
      childId,
      ids.map((id) => byId.get(id)).filter((person): person is Person => Boolean(person)),
    );
  }
  return byPerson;
}

function parentsFor(person: Person, parents: Map<string, Person[]>): Parents {
  const list = parents.get(person.id) ?? [];
  if (list.length === 0) return { father: null, mother: null };
  if (list.length === 1) {
    const only = list[0] as Person;
    return only.gender === 'male' ? { father: only, mother: null } : { father: null, mother: only };
  }
  const male = list.find((candidate) => candidate.gender === 'male') ?? null;
  const female = list.find((candidate) => candidate.gender === 'female' && candidate.id !== male?.id) ?? null;
  if (male && female) return { father: male, mother: female };
  return { father: list[0] as Person, mother: list[1] as Person };
}

/** Deepest ancestor chain length below `person`, capped so malformed cycles terminate. */
function computeAvailableDepth(
  person: Person,
  parents: Map<string, Person[]>,
  ancestors: Set<string>,
  depth: number,
  cap: number,
): number {
  if (depth >= cap) return depth;
  if (ancestors.has(person.id)) return depth;
  const { father, mother } = parentsFor(person, parents);
  const next = [father, mother].filter((candidate): candidate is Person => Boolean(candidate));
  if (next.length === 0) return depth;
  const nextAncestors = new Set(ancestors);
  nextAncestors.add(person.id);
  let deepest = depth;
  for (const parent of next) {
    if (nextAncestors.has(parent.id)) continue;
    deepest = Math.max(deepest, computeAvailableDepth(parent, parents, nextAncestors, depth + 1, cap));
  }
  return deepest;
}

/**
 * Trace every parent, grandparent and so on above `focusPersonId`. Paternal ancestors occupy the
 * left half of the binary fan (slots starting with a 0 bit) and maternal ancestors the right half;
 * missing slots inside the reachable depth stay null so they can be drawn as dashed placeholders.
 */
export function buildAncestorFan(
  project: FamilyProject,
  focusPersonId: string,
  options: BuildAncestorFanOptions = {},
): FanChartData {
  const byId = new Map(project.people.map((person) => [person.id, person]));
  const focus = byId.get(focusPersonId);
  if (!focus) throw new Error(t('fan.personMissing'));
  const parents = parentMap(project);
  const requested =
    options.generations === undefined || options.generations === 'all'
      ? FAN_MAX_GENERATIONS
      : clampGenerations(options.generations);
  const availableGenerations = computeAvailableDepth(
    focus,
    parents,
    new Set(),
    0,
    FAN_MAX_GENERATIONS + 1,
  );
  const limit = Math.min(requested, FAN_MAX_GENERATIONS);

  const slots: Array<Array<Person | null>> = [];
  let actualDepth = 0;
  const place = (person: Person, generation: number, slotIndex: number, chain: Set<string>): void => {
    if (generation >= limit) return;
    const { father, mother } = parentsFor(person, parents);
    if (!father && !mother) return;
    const nextGeneration = generation + 1;
    const rowSize = 2 ** nextGeneration;
    if (!slots[nextGeneration - 1]) {
      slots[nextGeneration - 1] = new Array<Person | null>(rowSize).fill(null);
    }
    const row = slots[nextGeneration - 1] as Array<Person | null>;
    const nextChain = new Set(chain);
    nextChain.add(person.id);
    if (father && !nextChain.has(father.id)) {
      const index = slotIndex * 2;
      row[index] = father;
      actualDepth = Math.max(actualDepth, nextGeneration);
      place(father, nextGeneration, index, nextChain);
    }
    if (mother && !nextChain.has(mother.id)) {
      const index = slotIndex * 2 + 1;
      row[index] = mother;
      actualDepth = Math.max(actualDepth, nextGeneration);
      place(mother, nextGeneration, index, nextChain);
    }
  };
  place(focus, 0, 0, new Set([focus.id]));

  let totalAncestors = 0;
  let unknownSlots = 0;
  for (let generation = 1; generation <= actualDepth; generation += 1) {
    const row = slots[generation - 1] ?? [];
    const previousRow = generation > 1 ? slots[generation - 2] : null;
    for (let slot = 0; slot < row.length; slot += 1) {
      if (row[slot]) {
        totalAncestors += 1;
      } else if (generation === 1 || Boolean(previousRow?.[Math.floor(slot / 2)])) {
        // Only direct missing parents of a known person become dashed placeholders; empty
        // branches are left blank instead of inventing placeholder ancestors for generations
        // we know nothing about.
        unknownSlots += 1;
      }
    }
  }
  return {
    focus,
    projectName: project.name,
    generations: actualDepth,
    availableGenerations,
    truncated: availableGenerations > actualDepth,
    totalAncestors,
    unknownSlots,
    slots,
  };
}

/* ───────────────────────────── fan rendering ───────────────────────────── */

const INK = '#2A2520';
const PAPER = '#FBF7F0';
const MUTED = '#7C7063';
const GOLD = '#C49A5C';
const SERIF = "'Fraunces Variable', Georgia, 'Times New Roman', serif";
const SANS = "'Manrope Variable', 'Helvetica Neue', Arial, sans-serif";

const PATERNAL = [
  '#234A72',
  '#2D5A85',
  '#396894',
  '#46769F',
  '#5887B1',
  '#70A0C2',
  '#8FB8D2',
  '#ADD0E2',
  '#C8DEEE',
];
const MATERNAL = [
  '#7C382F',
  '#94453A',
  '#A94E43',
  '#B45D50',
  '#C47466',
  '#D28D7F',
  '#DEA99D',
  '#E9C3B9',
  '#F1D7CF',
];
const NAME_FONTS = [30, 23, 18, 14.5, 12, 10.5, 9, 8, 7];
/** Below this wedge angle (degrees), or when the chord is narrower than this fraction of the ring,
 *  a wedge is a radial sliver: its label is rotated to run along the radius instead of horizontally. */
const RADIAL_LABEL_MAX_SPAN = 9;
const RADIAL_LABEL_MAX_CHORD_RATIO = 0.85;
/** Breathing room kept between rotated text and the wedge edges. */
const RADIAL_LABEL_PAD = 1.2;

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

function polar(cx: number, cy: number, radius: number, degrees: number): { x: number; y: number } {
  const radians = (degrees * Math.PI) / 180;
  return { x: cx + radius * Math.cos(radians), y: cy + radius * Math.sin(radians) };
}

function wedgePath(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startDeg: number,
  endDeg: number,
): string {
  const outerStart = polar(cx, cy, outerRadius, startDeg);
  const outerEnd = polar(cx, cy, outerRadius, endDeg);
  const innerEnd = polar(cx, cy, innerRadius, endDeg);
  const innerStart = polar(cx, cy, innerRadius, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${num(outerStart.x)} ${num(outerStart.y)}`,
    `A ${num(outerRadius)} ${num(outerRadius)} 0 ${largeArc} 1 ${num(outerEnd.x)} ${num(outerEnd.y)}`,
    `L ${num(innerEnd.x)} ${num(innerEnd.y)}`,
    `A ${num(innerRadius)} ${num(innerRadius)} 0 ${largeArc} 0 ${num(innerStart.x)} ${num(innerStart.y)}`,
    'Z',
  ].join(' ');
}

function estimateWidth(text: string, fontSize: number): number {
  return text.length * fontSize * 0.62;
}

function truncateToWidth(text: string, maxWidth: number, fontSize: number): string {
  if (estimateWidth(text, fontSize) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && estimateWidth(`${cut}…`, fontSize) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut.trimEnd()}…`;
}

function wrapWords(text: string, maxWidth: number, fontSize: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (lines.length >= maxLines) break;
    const candidate = current ? `${current} ${word}` : word;
    if (estimateWidth(candidate, fontSize) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      current = '';
      if (lines.length >= maxLines) break;
    }
    if (estimateWidth(word, fontSize) <= maxWidth) {
      current = word;
    } else {
      const truncated = truncateToWidth(word, maxWidth, fontSize);
      if (lines.length === maxLines - 1) {
        // Last allowed line: keep the remainder readable, with an ellipsis.
        const rest = words.slice(words.indexOf(word) + 1).join(' ');
        const merged = rest ? `${truncated} ${rest}` : truncated;
        lines.push(truncateToWidth(merged, maxWidth, fontSize));
        return lines;
      }
      lines.push(truncated);
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length > 0) {
    const last = lines[lines.length - 1] as string;
    lines[lines.length - 1] = truncateToWidth(last, maxWidth, fontSize);
  }
  return lines;
}

interface FittedLabel {
  lines: string[];
  font: number;
  dateFont: number;
  showDate: boolean;
}

function fitLabel(
  name: string,
  dates: string,
  maxWidth: number,
  maxHeight: number,
  initialFont: number,
  minFont: number,
  maxLines: number,
): FittedLabel | null {
  if (maxWidth < 22 || maxHeight < minFont * 1.05) return null;
  let font = initialFont;
  let fitted: string[] | null = null;
  while (font >= minFont) {
    const lines = wrapWords(name, maxWidth, font, maxLines);
    const height = lines.length * font * 1.08;
    const everyLineFits = lines.every((line) => estimateWidth(line, font) <= maxWidth + 0.5);
    if (lines.length > 0 && lines.length <= maxLines && everyLineFits && height <= maxHeight) {
      fitted = lines;
      break;
    }
    font = Math.max(minFont, font - 0.7);
  }
  if (!fitted) {
    const forced = wrapWords(name, maxWidth, minFont, maxLines);
    if (forced.length === 0 || forced.length * minFont * 1.08 > maxHeight + minFont * 0.3) return null;
    fitted = forced;
    font = minFont;
  }
  const dateFont = Math.max(6.5, font * 0.64);
  const remaining = maxHeight - fitted.length * font * 1.08;
  const showDate = Boolean(dates) && remaining >= dateFont * 1.38;
  return { lines: fitted, font, dateFont, showDate };
}

function fitSingleLine(text: string, initialFont: number, minFont: number, maxWidth: number): { text: string; font: number } {
  let font = initialFont;
  while (font > minFont && estimateWidth(text, font) > maxWidth) font -= 1;
  return { text: truncateToWidth(text, maxWidth, font), font };
}

interface RadialGeometry {
  /** Radius of the text block centre (middle of the ring band). */
  textRadius: number;
  /** Longest text run that fits along the radius. */
  radialBudget: number;
  /** Tangential width (chord) of the wedge at a given radius. */
  chordAt: (radius: number) => number;
}

interface RadialCandidate {
  lines: string[];
  font: number;
  /** Width of the longest line at `font` — the text's extent along the radius. */
  length: number;
}

/**
 * Largest font size at which `text` fits inside a thin wedge when rotated along the radius: one
 * radial line, or (for multi-word names) two stacked radial lines split at a word boundary.
 * Text always runs along the radius; the stack of lines grows tangentially, the narrow direction,
 * so a second line is only used when it does not cost a smaller font.
 */
function bestRadialLayout(
  text: string,
  geometry: RadialGeometry,
  initialFont: number,
  minFont: number,
  maxLines: number,
): RadialCandidate | null {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const options: string[][] = [[text]];
  if (maxLines >= 2) {
    for (let split = 1; split < words.length; split += 1) {
      options.push([words.slice(0, split).join(' '), words.slice(split).join(' ')]);
    }
  }
  let best: RadialCandidate | null = null;
  for (const lines of options) {
    for (let font = initialFont; font >= minFont - 0.001; font -= 0.5) {
      const length = Math.max(...lines.map((line) => estimateWidth(line, font)));
      if (length > geometry.radialBudget) continue;
      const innerRadius = geometry.textRadius - length / 2;
      if (innerRadius <= 1) continue;
      const height = lines.length * font * 1.08;
      if (height > geometry.chordAt(innerRadius) - RADIAL_LABEL_PAD * 2) continue;
      if (!best || font > best.font + 0.01) best = { lines: [...lines], font, length };
      break;
    }
  }
  return best;
}

/**
 * Fit a label for a narrow wedge: the whole name while it stays readable, otherwise the given
 * name alone (a long surname in a sliver would shrink to an unreadable size), plus the lifespan
 * years when a second radial line still fits.
 */
function fitRadialLabel(
  name: string,
  givenName: string,
  dates: string,
  geometry: RadialGeometry,
  initialFont: number,
  minFont: number,
  maxLines = 2,
): FittedLabel | null {
  const full = bestRadialLayout(name, geometry, initialFont, minFont, maxLines);
  const given = givenName && givenName !== name ? bestRadialLayout(givenName, geometry, initialFont, minFont, 1) : null;
  let chosen = full;
  if (!chosen) chosen = given;
  else if (given && chosen.font < given.font * 0.78) chosen = given;
  if (!chosen) return null;

  const dateFont = Math.max(6.5, Math.min(chosen.font * 0.64, 8.5));
  let showDate = false;
  if (dates) {
    const length = Math.max(chosen.length, estimateWidth(dates, dateFont));
    const height = chosen.lines.length * chosen.font * 1.08 + dateFont * 1.38;
    const innerRadius = geometry.textRadius - length / 2;
    showDate =
      length <= geometry.radialBudget &&
      innerRadius > 1 &&
      height <= geometry.chordAt(innerRadius) - RADIAL_LABEL_PAD * 2;
  }
  return { lines: chosen.lines, font: chosen.font, dateFont, showDate };
}

function fanYears(person: Person): string {
  const birth = yearOf(person.birthDate);
  const death = yearOf(person.deathDate);
  if (birth !== null && death !== null) return t('dates.yearsRange', { birth, death });
  if (birth !== null) {
    return person.deceased
      ? t('dates.bornShort', { year: birth })
      : t(person.gender === 'female' ? 'fan.bornWordFemale' : 'fan.bornWordMale', { year: birth });
  }
  if (death !== null) return t('dates.diedShort', { year: death });
  return '';
}

export interface RenderFanChartOptions {
  fontCss?: string;
  exportedAt?: Date;
}

export interface RenderedFanChart {
  svg: string;
  width: number;
  height: number;
}

/**
 * Draw a 180° pedigree fan: Dad's ancestors in cool blues on the left half, Mom's ancestors in
 * warm terracotta on the right, concentric generation rings, photos on nearer ancestors, dashed
 * placeholders for missing slots, and a focus medallion at the bottom centre.
 */
export function renderFanChartSvg(
  data: FanChartData,
  options: RenderFanChartOptions = {},
): RenderedFanChart {
  const W = FAN_CHART_WIDTH;
  const H = FAN_CHART_HEIGHT;
  const cx = W / 2;
  const cy = 1420;
  const rootR = 118;
  const fanInner = 154;
  const maxOuter = Math.min(cx - 90, cy - 250);
  const depth = data.generations;
  const ring = depth > 0 ? (maxOuter - fanInner) / depth : 0;
  const defs: string[] = [];
  const body: string[] = [];

  // Paper background with a quiet dotted texture, matching the editor's canvas.
  defs.push(
    '<pattern id="fan-dots" width="32" height="32" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.05" fill="#D9CDBB"/></pattern>',
  );
  body.push(`<rect width="${W}" height="${H}" fill="${PAPER}"/>`);
  body.push(`<rect width="${W}" height="${H}" fill="url(#fan-dots)" opacity="0.5"/>`);

  // Generation wedges.
  for (let generation = 1; generation <= depth; generation += 1) {
    const count = 2 ** generation;
    const spanDeg = 180 / count;
    const rInner = fanInner + (generation - 1) * ring;
    const rOuter = fanInner + generation * ring;
    const thickness = rOuter - rInner;
    const row = data.slots[generation - 1] ?? new Array<Person | null>(count).fill(null);
    const baseFont = NAME_FONTS[Math.min(NAME_FONTS.length - 1, generation - 1)] as number;
    for (let slot = 0; slot < count; slot += 1) {
      const person = row[slot] ?? null;
      const startDeg = 180 + slot * spanDeg;
      const endDeg = startDeg + spanDeg;
      const path = wedgePath(cx, cy, rInner, rOuter, startDeg, endDeg);
      const side = slot < count / 2 ? 'paternal' : 'maternal';
      if (!person) {
        const parentKnown =
          generation === 1 || Boolean(data.slots[generation - 2]?.[Math.floor(slot / 2)]);
        if (parentKnown) {
          body.push(
            `<path d="${path}" fill="#EFE4D6" fill-opacity="0.68" stroke="#B8A68F" stroke-width="1.7" stroke-dasharray="7 7" stroke-linejoin="round"/>`,
          );
        }
        continue;
      }
      const palette = side === 'paternal' ? PATERNAL : MATERNAL;
      const shade = Math.min(palette.length - 1, generation - 1);
      const fill = palette[shade] as string;
      const lightText = generation <= 4;
      const ink = lightText ? '#FFF9F0' : side === 'paternal' ? '#17324B' : '#4A211B';
      const subInk = lightText ? 'rgba(255,249,240,0.9)' : side === 'paternal' ? 'rgba(23,50,75,0.82)' : 'rgba(74,33,27,0.82)';
      body.push(
        `<path d="${path}" fill="${fill}" stroke="${PAPER}" stroke-width="2.6" stroke-linejoin="round"/>`,
      );

      const spanRad = (spanDeg * Math.PI) / 180;
      const midDeg = (startDeg + endDeg) / 2;
      const midRad = (midDeg * Math.PI) / 180;
      const spanSin = Math.sin(spanRad / 2);
      const midRadius = (rInner + rOuter) / 2;
      const chordMid = 2 * midRadius * spanSin;
      let photo: { x: number; y: number; r: number } | null = null;
      let textRadius = midRadius;
      let maxTextWidth = Math.max(18, chordMid * 0.7);
      let maxTextHeight = Math.max(10, thickness * 0.78);
      if (person.photo && generation <= 4 && thickness >= 104 && chordMid >= 150) {
        let pr = Math.min(38, thickness * 0.19, chordMid * 0.17);
        let photoRadius = rOuter - 10 - pr;
        pr = Math.min(pr, photoRadius * spanSin - 5);
        if (pr >= 13) {
          photoRadius = rOuter - 10 - pr;
          const innerEdge = photoRadius - pr;
          const textBand = innerEdge - rInner - 8;
          if (textBand >= 24) {
            photo = {
              x: cx + Math.cos(midRad) * photoRadius,
              y: cy + Math.sin(midRad) * photoRadius,
              r: pr,
            };
            textRadius = rInner + 8 + textBand / 2;
            maxTextHeight = textBand * 0.94;
            maxTextWidth = Math.max(18, 2 * textRadius * spanSin * 0.7);
          }
        }
      }
      if (photo) {
        const clipId = `fan-photo-${generation}-${slot}`;
        defs.push(
          `<clipPath id="${clipId}"><circle cx="${num(photo.x)}" cy="${num(photo.y)}" r="${num(photo.r)}"/></clipPath>`,
        );
        body.push(
          `<circle cx="${num(photo.x)}" cy="${num(photo.y)}" r="${num(photo.r + 2.5)}" fill="${PAPER}" stroke="${PAPER}" stroke-width="2"/>`,
          `<image href="${escapeXml(person.photo)}" x="${num(photo.x - photo.r)}" y="${num(photo.y - photo.r)}" width="${num(photo.r * 2)}" height="${num(photo.r * 2)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})"/>`,
          `<circle cx="${num(photo.x)}" cy="${num(photo.y)}" r="${num(photo.r)}" fill="none" stroke="rgba(255,255,255,0.62)" stroke-width="1.5"/>`,
        );
      }

      const years = fanYears(person);
      const radialMode = !photo && spanDeg < RADIAL_LABEL_MAX_SPAN && chordMid < thickness * RADIAL_LABEL_MAX_CHORD_RATIO;
      if (radialMode) {
        // Thin outer wedges are radial slivers: a horizontal name cannot fit and used to be dropped.
        // Rotate the label along the radius instead — left-half wedges read from the rim inwards,
        // right-half wedges outwards, so no name is ever upside down — and fall back to the given
        // name when the full name would have to shrink too much to stay legible.
        const geometry: RadialGeometry = {
          textRadius: midRadius,
          radialBudget: thickness * 0.86,
          chordAt: (radius) => 2 * radius * spanSin,
        };
        const label = fitRadialLabel(
          displayName(person),
          person.givenName.trim(),
          years,
          geometry,
          baseFont,
          Math.max(6.5, baseFont * 0.56),
        );
        if (label) {
          const textPoint = {
            x: cx + Math.cos(midRad) * midRadius,
            y: cy + Math.sin(midRad) * midRadius,
          };
          const rotation = midDeg < 270 ? midDeg - 180 : midDeg - 360;
          const nameHeight = label.lines.length * label.font * 1.08;
          const dateHeight = label.showDate ? label.dateFont * 1.38 : 0;
          const totalHeight = nameHeight + dateHeight;
          const topY = -totalHeight / 2;
          const clipId = `fan-text-${generation}-${slot}`;
          defs.push(`<clipPath id="${clipId}"><path d="${path}"/></clipPath>`);
          const parts: string[] = [
            `<g clip-path="url(#${clipId})" data-fan-label="${generation}-${slot}" data-fan-rotate="${num(rotation)}"><g transform="translate(${num(textPoint.x)} ${num(textPoint.y)}) rotate(${num(rotation)})">`,
          ];
          label.lines.forEach((line, index) => {
            const baseline = topY + label.font * 0.84 + index * label.font * 1.08;
            parts.push(
              `<text x="0" y="${num(baseline)}" text-anchor="middle" font-family="${SERIF}" font-size="${num(label.font)}" font-weight="${generation <= 2 ? 600 : 700}" fill="${ink}">${escapeXml(line)}</text>`,
            );
          });
          if (label.showDate) {
            const dateBaseline = topY + nameHeight + label.dateFont * 0.97;
            parts.push(
              `<text x="0" y="${num(dateBaseline)}" text-anchor="middle" font-family="${SANS}" font-size="${num(label.dateFont)}" font-weight="700" fill="${subInk}">${escapeXml(years)}</text>`,
            );
          }
          parts.push('</g></g>');
          body.push(parts.join(''));
        }
      } else {
        const maxLines =
          generation <= 4 ? 2 : generation <= 6 && chordMid >= 92 ? 2 : 1;
        const label = fitLabel(
          displayName(person),
          years,
          maxTextWidth,
          maxTextHeight,
          baseFont,
          Math.max(6.5, baseFont * 0.56),
          maxLines,
        );
        if (label) {
          const textPoint = {
            x: cx + Math.cos(midRad) * textRadius,
            y: cy + Math.sin(midRad) * textRadius,
          };
          const nameHeight = label.lines.length * label.font * 1.08;
          const dateHeight = label.showDate ? label.dateFont * 1.38 : 0;
          const totalHeight = nameHeight + dateHeight;
          const topY = textPoint.y - totalHeight / 2;
          const clipId = `fan-text-${generation}-${slot}`;
          defs.push(`<clipPath id="${clipId}"><path d="${path}"/></clipPath>`);
          const parts: string[] = [`<g clip-path="url(#${clipId})" data-fan-label="${generation}-${slot}">`];
          label.lines.forEach((line, index) => {
            const baseline = topY + label.font * 0.84 + index * label.font * 1.08;
            parts.push(
              `<text x="${num(textPoint.x)}" y="${num(baseline)}" text-anchor="middle" font-family="${SERIF}" font-size="${num(label.font)}" font-weight="${generation <= 2 ? 600 : 700}" fill="${ink}">${escapeXml(line)}</text>`,
            );
          });
          if (label.showDate) {
            const dateBaseline = topY + nameHeight + label.dateFont * 0.97;
            parts.push(
              `<text x="${num(textPoint.x)}" y="${num(dateBaseline)}" text-anchor="middle" font-family="${SANS}" font-size="${num(label.dateFont)}" font-weight="700" fill="${subInk}">${escapeXml(years)}</text>`,
            );
          }
          parts.push('</g>');
          body.push(parts.join(''));
        }
      }
    }
  }

  // Side labels above the fan rim, unless there are no ancestors yet.
  if (depth > 0) {
    const labelY = cy - maxOuter - 68;
    body.push(
      `<line x1="${cx}" y1="${labelY - 14}" x2="${cx}" y2="${labelY + 22}" stroke="#D7C7B2" stroke-width="1.6"/>`,
      `<text x="${cx - 14}" y="${labelY + 8}" text-anchor="end" font-family="${SANS}" font-size="14" font-weight="800" letter-spacing="2.2" fill="#3B6B99">DAD’S SIDE</text>`,
      `<text x="${cx + 14}" y="${labelY + 8}" text-anchor="start" font-family="${SANS}" font-size="14" font-weight="800" letter-spacing="2.2" fill="#A65246">MOM’S SIDE</text>`,
    );
  }

  // Focus medallion at the centre/bottom of the fan.
  body.push(
    `<circle cx="${cx}" cy="${cy}" r="${rootR + 12}" fill="${PAPER}" stroke="#E7D8C4" stroke-width="2"/>`,
  );
  if (data.focus.photo) {
    defs.push(
      `<clipPath id="fan-root-photo"><circle cx="${cx}" cy="${cy}" r="${rootR - 5}"/></clipPath>`,
    );
    body.push(
      `<circle cx="${cx}" cy="${cy}" r="${rootR}" fill="#E9DBC9"/>`,
      `<image href="${escapeXml(data.focus.photo)}" x="${cx - rootR + 5}" y="${cy - rootR + 5}" width="${(rootR - 5) * 2}" height="${(rootR - 5) * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#fan-root-photo)"/>`,
    );
  } else {
    body.push(
      `<circle cx="${cx}" cy="${cy}" r="${rootR}" fill="#2C3B45"/>`,
      `<text x="${cx}" y="${cy + 18}" text-anchor="middle" font-family="${SERIF}" font-size="54" font-weight="600" fill="#FFF8EC">${escapeXml(initialsOf(data.focus))}</text>`,
    );
  }
  body.push(
    `<circle cx="${cx}" cy="${cy}" r="${rootR}" fill="none" stroke="${GOLD}" stroke-width="3.5"/>`,
  );

  // No-parents-yet decorative fan hint.
  if (depth === 0) {
    for (let index = 0; index < 3; index += 1) {
      const radius = 270 + index * 170;
      const start = polar(cx, cy, radius, 180);
      const end = polar(cx, cy, radius, 360);
      body.push(
        `<path d="M ${num(start.x)} ${num(start.y)} A ${radius} ${radius} 0 0 1 ${num(end.x)} ${num(end.y)}" fill="none" stroke="#DCCDBB" stroke-width="2" stroke-dasharray="8 10" stroke-linecap="round"/>`,
      );
    }
    const notePoint = polar(cx, cy, 430, 270);
    body.push(
      `<text x="${cx}" y="${num(notePoint.y - 4)}" text-anchor="middle" font-family="${SERIF}" font-size="28" font-weight="600" fill="${INK}">${escapeXml(t('fan.noneTitle'))}</text>`,
      `<text x="${cx}" y="${num(notePoint.y + 28)}" text-anchor="middle" font-family="${SANS}" font-size="16" font-weight="500" fill="${MUTED}">${escapeXml(t('fan.noneBody'))}</text>`,
    );
  }

  // Focus name and lifespan under the medallion.
  const focusName = fitSingleLine(displayName(data.focus), 34, 21, 920);
  const focusYears = fanYears(data.focus);
  const nameY = cy + rootR + 48;
  body.push(
    `<text x="${cx}" y="${nameY}" text-anchor="middle" font-family="${SERIF}" font-size="${num(focusName.font)}" font-weight="600" fill="${INK}">${escapeXml(focusName.text)}</text>`,
  );
  if (focusYears) {
    body.push(
      `<text x="${cx}" y="${nameY + 31}" text-anchor="middle" font-family="${SANS}" font-size="18" font-weight="600" fill="${MUTED}">${escapeXml(focusYears)}</text>`,
    );
  }

  // Header: eyebrow, title, project/depth summary, legend.
  body.push(
    `<text x="88" y="70" font-family="${SANS}" font-size="14" font-weight="800" letter-spacing="3.2" fill="#9A6B45">${escapeXml(t('fan.eyebrow'))}</text>`,
  );
  const legendX = W - 330;
  const titleMaxWidth = legendX - 88 - 70;
  const title = fitSingleLine(t('fan.title', { name: displayName(data.focus) }), 46, 29, titleMaxWidth);
  body.push(
    `<text x="88" y="124" font-family="${SERIF}" font-size="${num(title.font)}" font-weight="600" fill="${INK}">${escapeXml(title.text)}</text>`,
  );
  const generationLabel = tp('fan.generation', data.generations);
  const ancestorLabel = tp('fan.ancestor', data.totalAncestors);
  const summary =
    data.generations === 0
      ? t('fan.noAncestorsSubtitle', { project: data.projectName })
      : t('fan.subtitle', { project: data.projectName, generations: generationLabel, ancestors: ancestorLabel });
  const subtitle = fitSingleLine(summary, 16, 12, titleMaxWidth);
  body.push(
    `<text x="88" y="158" font-family="${SANS}" font-size="${num(subtitle.font)}" font-weight="500" fill="${MUTED}">${escapeXml(subtitle.text)}</text>`,
  );
  const legendItems = [
    { color: '#396894', label: t('fan.legendDad'), dashed: false },
    { color: '#A94E43', label: t('fan.legendMom'), dashed: false },
    { color: '#EFE4D6', label: t('fan.legendNotRecorded'), dashed: true },
  ];
  legendItems.forEach((item, index) => {
    const y = 88 + index * 34;
    if (item.dashed) {
      body.push(
        `<rect x="${legendX}" y="${y - 13}" width="20" height="20" rx="4" fill="${item.color}" stroke="#B9A78F" stroke-width="1.5" stroke-dasharray="4 4"/>`,
      );
    } else {
      body.push(
        `<rect x="${legendX}" y="${y - 13}" width="20" height="20" rx="4" fill="${item.color}"/>`,
      );
    }
    body.push(
      `<text x="${legendX + 30}" y="${y + 2}" font-family="${SANS}" font-size="15" font-weight="700" fill="#4C4339">${escapeXml(item.label)}</text>`,
    );
  });

  // Footer.
  body.push(
    `<line x1="88" y1="${H - 64}" x2="${W - 88}" y2="${H - 64}" stroke="#E4D7C6" stroke-width="1.5"/>`,
    `<text x="88" y="${H - 31}" font-family="${SANS}" font-size="13" font-weight="600" fill="#8B7E6F">Rootline · ${escapeXml(data.projectName)}</text>`,
  );
  const exportedAt = options.exportedAt ?? new Date();
  body.push(
    `<text x="${W - 88}" y="${H - 31}" text-anchor="end" font-family="${SANS}" font-size="13" font-weight="600" fill="#8B7E6F">${escapeXml(t('client.exportedOn', { date: formatLongDate(exportedAt) }))}</text>`,
  );

  const fontStyle = options.fontCss ? `<style>${options.fontCss}</style>` : '';
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeXml(t('fan.aria', { name: displayName(data.focus) }))}">`,
    `<defs>${fontStyle}${defs.join('')}</defs>`,
    ...body,
    '</svg>',
  ].join('\n');
  return { svg, width: W, height: H };
}

/** Logical SVG canvas for the full-circle ancestor fan chart. */
export const FULL_FAN_CHART_WIDTH = 2400;
export const FULL_FAN_CHART_HEIGHT = 2200;

/**
 * Draw the full-circle variant of the ancestor fan: the focus medallion sits in the centre,
 * Mom's ancestors fill the upper half (terracotta) and Dad's ancestors fill the lower half
 * (blue). Every generation is a full concentric ring, splitting recursively at each midpoint
 * exactly like the half fan; the first parent of a wedge sits on the left and the second on the
 * right. Photos, dashed missing-parent placeholders, labels and export chrome match the half fan.
 */
export function renderFullFanChartSvg(
  data: FanChartData,
  options: RenderFanChartOptions = {},
): RenderedFanChart {
  const W = FULL_FAN_CHART_WIDTH;
  const H = FULL_FAN_CHART_HEIGHT;
  const cx = W / 2;
  const cy = 1120;
  const rootR = 150;
  const fanInner = 182;
  const maxOuter = Math.min(cx - 90, cy - 220, H - 90 - cy);
  const depth = data.generations;
  const ring = depth > 0 ? (maxOuter - fanInner) / depth : 0;
  const defs: string[] = [];
  const body: string[] = [];

  defs.push(
    '<pattern id="fan-dots" width="32" height="32" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.05" fill="#D9CDBB"/></pattern>',
  );
  body.push(`<rect width="${W}" height="${H}" fill="${PAPER}"/>`);
  body.push(`<rect width="${W}" height="${H}" fill="url(#fan-dots)" opacity="0.5"/>`);

  for (let generation = 1; generation <= depth; generation += 1) {
    const count = 2 ** generation;
    const half = count / 2;
    const spanDeg = 360 / count;
    const rInner = fanInner + (generation - 1) * ring;
    const rOuter = fanInner + generation * ring;
    const thickness = rOuter - rInner;
    const row = data.slots[generation - 1] ?? new Array<Person | null>(count).fill(null);
    const baseFont = NAME_FONTS[Math.min(NAME_FONTS.length - 1, generation - 1)] as number;
    for (let slot = 0; slot < count; slot += 1) {
      const person = row[slot] ?? null;
      let startDeg: number;
      let endDeg: number;
      let side: 'paternal' | 'maternal';
      if (slot < half) {
        // Dad's side: lower half, left-to-right in slot order.
        const k = slot;
        startDeg = 180 - (k + 1) * spanDeg;
        endDeg = 180 - k * spanDeg;
        side = 'paternal';
      } else {
        // Mom's side: upper half, left-to-right in slot order.
        const j = slot - half;
        startDeg = 180 + j * spanDeg;
        endDeg = startDeg + spanDeg;
        side = 'maternal';
      }
      const path = wedgePath(cx, cy, rInner, rOuter, startDeg, endDeg);
      if (!person) {
        const parentKnown =
          generation === 1 || Boolean(data.slots[generation - 2]?.[Math.floor(slot / 2)]);
        if (parentKnown) {
          body.push(
            `<path d="${path}" fill="#EFE4D6" fill-opacity="0.68" stroke="#B8A68F" stroke-width="1.7" stroke-dasharray="7 7" stroke-linejoin="round"/>`,
          );
        }
        continue;
      }
      const palette = side === 'paternal' ? PATERNAL : MATERNAL;
      const shade = Math.min(palette.length - 1, generation - 1);
      const fill = palette[shade] as string;
      const lightText = generation <= 4;
      const ink = lightText ? '#FFF9F0' : side === 'paternal' ? '#17324B' : '#4A211B';
      const subInk = lightText ? 'rgba(255,249,240,0.9)' : side === 'paternal' ? 'rgba(23,50,75,0.82)' : 'rgba(74,33,27,0.82)';
      body.push(
        `<path d="${path}" fill="${fill}" stroke="${PAPER}" stroke-width="2.6" stroke-linejoin="round"/>`,
      );

      const spanRad = (spanDeg * Math.PI) / 180;
      const midDeg = (startDeg + endDeg) / 2;
      const midRad = (midDeg * Math.PI) / 180;
      const spanSin = Math.sin(spanRad / 2);
      const midRadius = (rInner + rOuter) / 2;
      const chordMid = 2 * midRadius * spanSin;
      let photo: { x: number; y: number; r: number } | null = null;
      let textRadius = midRadius;
      let maxTextWidth = Math.max(18, chordMid * 0.7);
      let maxTextHeight = Math.max(10, thickness * 0.78);
      if (person.photo && generation <= 4 && thickness >= 104 && chordMid >= 150) {
        let pr = Math.min(38, thickness * 0.19, chordMid * 0.17);
        let photoRadius = rOuter - 10 - pr;
        pr = Math.min(pr, photoRadius * spanSin - 5);
        if (pr >= 13) {
          photoRadius = rOuter - 10 - pr;
          const innerEdge = photoRadius - pr;
          const textBand = innerEdge - rInner - 8;
          if (textBand >= 24) {
            photo = {
              x: cx + Math.cos(midRad) * photoRadius,
              y: cy + Math.sin(midRad) * photoRadius,
              r: pr,
            };
            textRadius = rInner + 8 + textBand / 2;
            maxTextHeight = textBand * 0.94;
            maxTextWidth = Math.max(18, 2 * textRadius * spanSin * 0.7);
          }
        }
      }
      if (photo) {
        const clipId = `full-fan-photo-${generation}-${slot}`;
        defs.push(
          `<clipPath id="${clipId}"><circle cx="${num(photo.x)}" cy="${num(photo.y)}" r="${num(photo.r)}"/></clipPath>`,
        );
        body.push(
          `<circle cx="${num(photo.x)}" cy="${num(photo.y)}" r="${num(photo.r + 2.5)}" fill="${PAPER}" stroke="${PAPER}" stroke-width="2"/>`,
          `<image href="${escapeXml(person.photo)}" x="${num(photo.x - photo.r)}" y="${num(photo.y - photo.r)}" width="${num(photo.r * 2)}" height="${num(photo.r * 2)}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})"/>`,
          `<circle cx="${num(photo.x)}" cy="${num(photo.y)}" r="${num(photo.r)}" fill="none" stroke="rgba(255,255,255,0.62)" stroke-width="1.5"/>`,
        );
      }

      const years = fanYears(person);
      // From the sixth generation on, the tangential arc is too short for a full name and
      // wrapping looks broken. Flip those labels 90° so they run radially along the wedge,
      // where every generation keeps the same ring thickness to work with.
      const radialMode = !photo && spanDeg < RADIAL_LABEL_MAX_SPAN;
      if (radialMode) {
        const geometry: RadialGeometry = {
          textRadius: midRadius,
          radialBudget: thickness * 0.86,
          chordAt: (radius) => 2 * radius * spanSin,
        };
        const label = fitRadialLabel(
          displayName(person),
          person.givenName.trim(),
          years,
          geometry,
          baseFont,
          Math.max(6.5, baseFont * 0.56),
          1,
        );
        if (label) {
          const textPoint = {
            x: cx + Math.cos(midRad) * midRadius,
            y: cy + Math.sin(midRad) * midRadius,
          };
          // Left-half spokes read from the rim inwards, right-half spokes outwards, so the
          // rotated text is never upside down anywhere on the circle.
          const rotation =
            midDeg >= 90 && midDeg <= 270
              ? midDeg - 180
              : midDeg > 270
                ? midDeg - 360
                : midDeg;
          const nameHeight = label.lines.length * label.font * 1.08;
          const dateHeight = label.showDate ? label.dateFont * 1.38 : 0;
          const totalHeight = nameHeight + dateHeight;
          const topY = -totalHeight / 2;
          const midX = cx + Math.cos(midRad) * midRadius;
          const midY = cy + Math.sin(midRad) * midRadius;
          const clipId = `full-fan-text-${generation}-${slot}`;
          defs.push(`<clipPath id="${clipId}"><path d="${path}"/></clipPath>`);
          const parts: string[] = [
            `<g clip-path="url(#${clipId})" data-fan-label="${generation}-${slot}" data-fan-mid-x="${num(midX)}" data-fan-mid-y="${num(midY)}" data-fan-side="${side}" data-fan-rotate="${num(rotation)}" data-fan-radial="1"><g transform="translate(${num(textPoint.x)} ${num(textPoint.y)}) rotate(${num(rotation)})">`,
          ];
          label.lines.forEach((line, index) => {
            const baseline = topY + label.font * 0.84 + index * label.font * 1.08;
            parts.push(
              `<text x="0" y="${num(baseline)}" text-anchor="middle" font-family="${SERIF}" font-size="${num(label.font)}" font-weight="${generation <= 2 ? 600 : 700}" fill="${ink}">${escapeXml(line)}</text>`,
            );
          });
          if (label.showDate) {
            const dateBaseline = topY + nameHeight + label.dateFont * 0.97;
            parts.push(
              `<text x="0" y="${num(dateBaseline)}" text-anchor="middle" font-family="${SANS}" font-size="${num(label.dateFont)}" font-weight="700" fill="${subInk}">${escapeXml(years)}</text>`,
            );
          }
          parts.push('</g></g>');
          body.push(parts.join(''));
        }
      } else {
      // Full-circle labels follow the curve of the ring. Mom's (upper) arcs read left to right
      // over the top; Dad's (lower) arcs read left to right underneath, both upright.
      const arcWidth = Math.max(
        maxTextWidth,
        spanRad * Math.max(rInner + 8, textRadius - 30) * 0.78,
      );
      const maxLines = generation <= 4 ? 2 : generation <= 6 && chordMid >= 92 ? 2 : 1;
      const label = fitLabel(
        displayName(person),
        years,
        arcWidth,
        maxTextHeight,
        baseFont,
        Math.max(6.5, baseFont * 0.56),
        maxLines,
      );
      if (label) {
        const lineHeight = label.font * 1.08;
        const nameHeight = label.lines.length * lineHeight;
        const dateHeight = label.showDate ? label.dateFont * 1.38 : 0;
        const totalHeight = nameHeight + dateHeight;
        const midX = cx + Math.cos(midRad) * midRadius;
        const midY = cy + Math.sin(midRad) * midRadius;
        const clipId = `full-fan-text-${generation}-${slot}`;
        defs.push(`<clipPath id="${clipId}"><path d="${path}"/></clipPath>`);
        const pointOnCircle = (radius: number, angleDeg: number): string => {
          const rad = (angleDeg * Math.PI) / 180;
          return `${num(cx + Math.cos(rad) * radius)} ${num(cy + Math.sin(rad) * radius)}`;
        };
        const arcPath = (radius: number): string => {
          // Maternal wedges run clockwise over the top; paternal wedges run counter-clockwise
          // underneath so the text stays upright and reads left-to-right on both halves.
          const fromDeg = side === 'maternal' ? startDeg : endDeg;
          const toDeg = side === 'maternal' ? endDeg : startDeg;
          const sweep = side === 'maternal' ? 1 : 0;
          return `M ${pointOnCircle(radius, fromDeg)} A ${num(radius)} ${num(radius)} 0 0 ${sweep} ${pointOnCircle(radius, toDeg)}`;
        };
        const radiusForOffset = (offset: number): number =>
          side === 'maternal' ? textRadius - offset : textRadius + offset;
        const parts: string[] = [
          `<g clip-path="url(#${clipId})" data-fan-label="${generation}-${slot}" data-fan-mid-x="${num(midX)}" data-fan-mid-y="${num(midY)}" data-fan-side="${side}" data-fan-curve="1">`,
        ];
        label.lines.forEach((line, index) => {
          const offset = -totalHeight / 2 + label.font * 0.84 + index * lineHeight;
          const radius = radiusForOffset(offset);
          const arcId = `full-fan-arc-${generation}-${slot}-${index}`;
          defs.push(`<path id="${arcId}" d="${arcPath(radius)}"/>`);
          parts.push(
            `<text text-anchor="middle" font-family="${SERIF}" font-size="${num(label.font)}" font-weight="${generation <= 2 ? 600 : 700}" fill="${ink}"><textPath href="#${arcId}" startOffset="50%">${escapeXml(line)}</textPath></text>`,
          );
        });
        if (label.showDate) {
          const offset = -totalHeight / 2 + nameHeight + label.dateFont * 0.97;
          const radius = radiusForOffset(offset);
          const arcId = `full-fan-arc-${generation}-${slot}-date`;
          defs.push(`<path id="${arcId}" d="${arcPath(radius)}"/>`);
          parts.push(
            `<text text-anchor="middle" font-family="${SANS}" font-size="${num(label.dateFont)}" font-weight="700" fill="${subInk}"><textPath href="#${arcId}" startOffset="50%">${escapeXml(years)}</textPath></text>`,
          );
        }
        parts.push('</g>');
        body.push(parts.join(''));
      }
      }
    }
  }

  // Upper/lower side captions outside the circle.
  if (depth > 0) {
    const topY = cy - maxOuter - 28;
    const bottomY = cy + maxOuter + 42;
    body.push(
      `<text x="${cx}" y="${topY}" text-anchor="middle" font-family="${SANS}" font-size="14" font-weight="800" letter-spacing="2.2" fill="#A94E43">${escapeXml(t('fan.fullSideMom'))}</text>`,
      `<text x="${cx}" y="${bottomY}" text-anchor="middle" font-family="${SANS}" font-size="14" font-weight="800" letter-spacing="2.2" fill="#396894">${escapeXml(t('fan.fullSideDad'))}</text>`,
    );
  }

  // Focus medallion in the centre of the circle.
  body.push(
    `<circle cx="${cx}" cy="${cy}" r="${rootR + 12}" fill="${PAPER}" stroke="#E7D8C4" stroke-width="2"/>`,
  );
  if (data.focus.photo) {
    defs.push(
      `<clipPath id="full-fan-root-photo"><circle cx="${cx}" cy="${cy}" r="${rootR - 5}"/></clipPath>`,
    );
    body.push(
      `<circle cx="${cx}" cy="${cy}" r="${rootR}" fill="#E9DBC9"/>`,
      `<image href="${escapeXml(data.focus.photo)}" x="${cx - rootR + 5}" y="${cy - rootR + 5}" width="${(rootR - 5) * 2}" height="${(rootR - 5) * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#full-fan-root-photo)"/>`,
    );
    const ribbonName = fitSingleLine(displayName(data.focus), 15, 10, 236);
    const ribbonY = cy + rootR - 52;
    body.push(
      `<rect x="${cx - 132}" y="${ribbonY}" width="264" height="38" rx="19" fill="rgba(24,34,40,0.82)"/>`,
      `<text x="${cx}" y="${ribbonY + 24}" text-anchor="middle" font-family="${SERIF}" font-size="${num(ribbonName.font)}" font-weight="600" fill="#FFF8EC">${escapeXml(ribbonName.text)}</text>`,
    );
  } else {
    body.push(
      `<circle cx="${cx}" cy="${cy}" r="${rootR}" fill="#2C3B45"/>`,
      `<text x="${cx}" y="${cy - 10}" text-anchor="middle" font-family="${SERIF}" font-size="44" font-weight="600" fill="#FFF8EC">${escapeXml(initialsOf(data.focus))}</text>`,
    );
    const focusName = fitSingleLine(displayName(data.focus), 22, 12, 244);
    body.push(
      `<text x="${cx}" y="${cy + 30}" text-anchor="middle" font-family="${SERIF}" font-size="${num(focusName.font)}" font-weight="600" fill="#FFF8EC">${escapeXml(focusName.text)}</text>`,
    );
    const focusYears = fanYears(data.focus);
    if (focusYears) {
      body.push(
        `<text x="${cx}" y="${cy + 54}" text-anchor="middle" font-family="${SANS}" font-size="13" font-weight="600" fill="rgba(255,248,236,0.82)">${escapeXml(focusYears)}</text>`,
      );
    }
  }
  body.push(
    `<circle cx="${cx}" cy="${cy}" r="${rootR}" fill="none" stroke="${GOLD}" stroke-width="3.5"/>`,
  );

  if (depth === 0) {
    for (let index = 0; index < 3; index += 1) {
      const radius = 270 + index * 160;
      body.push(
        `<circle cx="${cx}" cy="${cy}" r="${radius}" fill="none" stroke="#DCCDBB" stroke-width="2" stroke-dasharray="8 10" stroke-linecap="round"/>`,
      );
    }
    body.push(
      `<text x="${cx}" y="${cy - 420}" text-anchor="middle" font-family="${SERIF}" font-size="28" font-weight="600" fill="${INK}">${escapeXml(t('fan.noneTitle'))}</text>`,
      `<text x="${cx}" y="${cy - 388}" text-anchor="middle" font-family="${SANS}" font-size="16" font-weight="500" fill="${MUTED}">${escapeXml(t('fan.noneBody'))}</text>`,
    );
  }

  // Header: eyebrow, title, project/depth summary, legend.
  body.push(
    `<text x="88" y="70" font-family="${SANS}" font-size="14" font-weight="800" letter-spacing="3.2" fill="#9A6B45">${escapeXml(t('fan.fullEyebrow'))}</text>`,
  );
  const legendX = W - 330;
  const titleMaxWidth = legendX - 88 - 70;
  const title = fitSingleLine(t('fan.title', { name: displayName(data.focus) }), 46, 29, titleMaxWidth);
  body.push(
    `<text x="88" y="124" font-family="${SERIF}" font-size="${num(title.font)}" font-weight="600" fill="${INK}">${escapeXml(title.text)}</text>`,
  );
  const generationLabel = tp('fan.generation', data.generations);
  const ancestorLabel = tp('fan.ancestor', data.totalAncestors);
  const summary =
    data.generations === 0
      ? t('fan.noAncestorsSubtitle', { project: data.projectName })
      : t('fan.subtitle', { project: data.projectName, generations: generationLabel, ancestors: ancestorLabel });
  const subtitle = fitSingleLine(summary, 16, 12, titleMaxWidth);
  body.push(
    `<text x="88" y="158" font-family="${SANS}" font-size="${num(subtitle.font)}" font-weight="500" fill="${MUTED}">${escapeXml(subtitle.text)}</text>`,
  );
  const legendItems = [
    { color: '#A94E43', label: t('fan.legendMom'), dashed: false },
    { color: '#396894', label: t('fan.legendDad'), dashed: false },
    { color: '#EFE4D6', label: t('fan.legendNotRecorded'), dashed: true },
  ];
  legendItems.forEach((item, index) => {
    const y = 88 + index * 34;
    if (item.dashed) {
      body.push(
        `<rect x="${legendX}" y="${y - 13}" width="20" height="20" rx="4" fill="${item.color}" stroke="#B9A78F" stroke-width="1.5" stroke-dasharray="4 4"/>`,
      );
    } else {
      body.push(
        `<rect x="${legendX}" y="${y - 13}" width="20" height="20" rx="4" fill="${item.color}"/>`,
      );
    }
    body.push(
      `<text x="${legendX + 30}" y="${y + 2}" font-family="${SANS}" font-size="15" font-weight="700" fill="#4C4339">${escapeXml(item.label)}</text>`,
    );
  });

  // Footer.
  body.push(
    `<line x1="88" y1="${H - 64}" x2="${W - 88}" y2="${H - 64}" stroke="#E4D7C6" stroke-width="1.5"/>`,
    `<text x="88" y="${H - 31}" font-family="${SANS}" font-size="13" font-weight="600" fill="#8B7E6F">Rootline · ${escapeXml(data.projectName)}</text>`,
  );
  const exportedAt = options.exportedAt ?? new Date();
  body.push(
    `<text x="${W - 88}" y="${H - 31}" text-anchor="end" font-family="${SANS}" font-size="13" font-weight="600" fill="#8B7E6F">${escapeXml(t('client.exportedOn', { date: formatLongDate(exportedAt) }))}</text>`,
  );

  const fontStyle = options.fontCss ? `<style>${options.fontCss}</style>` : '';
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeXml(t('fan.fullAria', { name: displayName(data.focus) }))}">`,
    `<defs>${fontStyle}${defs.join('')}</defs>`,
    ...body,
    '</svg>',
  ].join('\n');
  return { svg, width: W, height: H };
}

