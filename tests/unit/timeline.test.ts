import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import { createEmptyProject } from '../../src/shared/ops';
import { validateProject } from '../../src/shared/validate';
import {
  TIMELINE_AXIS_ROWS,
  TIMELINE_PLOT_LEFT,
  TIMELINE_PLOT_RIGHT,
  TIMELINE_ROW_HEIGHT,
  TIMELINE_WIDTH,
  buildTimeline,
  renderTimelineSvg,
  timelineHeight,
  timelineSummaryParts,
  timelineYearsLabel,
} from '../../src/shared/timeline';
import type { FamilyProject, Person } from '../../src/shared/types';

const FIXED_DATE = new Date('2026-12-23T12:00:00Z');
const TODAY = { today: FIXED_DATE };

function person(id: string, givenName: string, familyName: string, patch: Partial<Person> = {}): Person {
  return {
    id,
    givenName,
    familyName,
    gender: 'female',
    deceased: false,
    birthDate: '',
    deathDate: '',
    birthPlace: '',
    deathPlace: '',
    occupation: '',
    notes: '',
    photo: '',
    createdAt: '2025-01-01T10:00:00.000Z',
    ...patch,
  };
}

function projectWith(people: Person[]): FamilyProject {
  const base = createEmptyProject('Timeline test');
  const result = validateProject({ ...base, people, unions: [] });
  if (!result.ok) throw new Error(result.error);
  return result.project;
}

/**
 * Six dated people plus one without any year:
 * Ada & Gus have both years, Ben & Fay are living with only a birth year (ongoing),
 * Cora has only a death year and Dan has the same year for birth and death.
 */
function sample(): FamilyProject {
  return projectWith([
    person('p_a', 'Ada', 'Lovelace', { deceased: true, birthDate: '1900-05-01', deathDate: '1950' }),
    person('p_b', 'Ben', 'Living', { birthDate: '1920' }),
    person('p_c', 'Cora', 'OnlyDeath', { deceased: true, deathDate: '1930' }),
    person('p_d', 'Dan', 'SameYear', { deceased: true, birthDate: '1905', deathDate: '1905' }),
    person('p_e', 'Eve', 'NoDates'),
    person('p_f', 'Fay', 'Loose', { birthDate: 'abt. 1890' }),
    person('p_g', 'Gus', 'Later', { deceased: true, birthDate: '1940', deathDate: '1960' }),
  ]);
}

/** x position of a year on the sheet's axis. */
function xPos(data: ReturnType<typeof buildTimeline>, year: number): number {
  return (
    TIMELINE_PLOT_LEFT +
    ((year - data.startYear) / (data.endYear - data.startYear)) * (TIMELINE_PLOT_RIGHT - TIMELINE_PLOT_LEFT)
  );
}

function markWith(svg: string, attribute: string, personId: string): string {
  const marks = svg.match(/<(?:rect|circle) [^>]*data-timeline-kind="(?:bar|ongoing|point)"[^>]*>/g) ?? [];
  return marks.find((mark) => mark.includes(`data-person-id="${personId}"`) && mark.includes(attribute)) ?? '';
}

describe('life timeline data', () => {
  it('keeps only people with a birth and/or death year and orders them by year, then name', () => {
    const data = buildTimeline(sample(), TODAY);
    expect(data.totalPeople).toBe(7);
    expect(data.datedPeople).toBe(6);
    expect(data.entries.map((entry) => entry.person.id)).toEqual(['p_f', 'p_a', 'p_d', 'p_b', 'p_c', 'p_g']);
    expect(data.entries.map((entry) => entry.sortYear)).toEqual([1890, 1900, 1905, 1920, 1930, 1940]);
    expect(data.entries.map((entry) => [entry.birthYear, entry.deathYear])).toEqual([
      [1890, null],
      [1900, 1950],
      [1905, 1905],
      [1920, null],
      [null, 1930],
      [1940, 1960],
    ]);
    expect(data.lifespans).toBe(3); // Ada, Dan (same year) and Gus
    expect(data.deathOnly).toBe(1); // Cora
    // Living people with only a birth year are "ongoing": their line runs up to today.
    expect(data.ongoing).toBe(2); // Fay, Ben
    expect(data.birthOnly).toBe(0);
    expect(data.entries.map((entry) => entry.ongoing)).toEqual([true, false, false, true, false, false]);
    expect(data.todayYear).toBe(2026);
  });

  it('separates ongoing living people from single-date rows (deceased birth-only and future births)', () => {
    const data = buildTimeline(
      projectWith([
        person('p_old', 'Old', 'One', { deceased: true, birthDate: '1700', deathDate: '1760' }),
        person('p_born', 'Born', 'Only', { deceased: true, birthDate: '1800' }),
        person('p_future', 'Future', 'Child', { birthDate: '2030' }),
      ]),
      TODAY,
    );
    // Born-only deceased person is NOT ongoing and the future child (born after today) is not either.
    expect(data.entries.map((entry) => [entry.person.id, entry.ongoing])).toEqual([
      ['p_old', false],
      ['p_born', false],
      ['p_future', false],
    ]);
    expect(data.lifespans).toBe(1);
    expect(data.ongoing).toBe(0);
    expect(data.birthOnly).toBe(2);
    // Nobody is ongoing, so the axis simply rounds out the data (2030 → 2050) instead of
    // stretching to today.
    expect(data.tickStep).toBe(50);
    expect(data.startYear).toBe(1700);
    expect(data.endYear).toBe(2050);
    expect(data.ticks).toEqual([1700, 1750, 1800, 1850, 1900, 1950, 2000, 2050]);
    expect(data.todayYear).toBe(2026);
    expect(timelineSummaryParts(data)).toBe('1 lifespan · 2 single dates');
  });

  it('builds a tidy axis covering the data and today when someone is ongoing', () => {
    const data = buildTimeline(sample(), TODAY);
    expect(data.minYear).toBe(1890);
    expect(data.maxYear).toBe(1960);
    // Ongoing lines reach 2026, so the axis extends to cover today.
    expect(data.tickStep).toBe(20);
    expect(data.startYear).toBe(1880);
    expect(data.endYear).toBe(2040);
    expect(data.ticks).toEqual([1880, 1900, 1920, 1940, 1960, 1980, 2000, 2020, 2040]);
    expect(timelineSummaryParts(data)).toBe('3 lifespans · 2 ongoing · 1 single date');

    // A single living person born in 1900 still gets an axis reaching today.
    const single = projectWith([person('p_only', 'Solo', 'One', { birthDate: '1900' })]);
    const one = buildTimeline(single, TODAY);
    expect(one.ongoing).toBe(1);
    expect(one.startYear).toBe(1900);
    expect(one.endYear).toBeGreaterThanOrEqual(2026);
    expect(one.ticks.length).toBeGreaterThanOrEqual(2);
    expect(one.ticks).toContain(1900);
    expect(one.ticks[one.ticks.length - 1]).toBeGreaterThanOrEqual(2026);

    // A wide range switches to larger steps and stays within the tick budget.
    const wide = projectWith([
      person('p_old', 'Old', 'One', { deceased: true, birthDate: '1700', deathDate: '1760' }),
      person('p_new', 'New', 'One', { birthDate: '2020' }),
    ]);
    const broad = buildTimeline(wide, TODAY);
    expect(broad.ongoing).toBe(1);
    expect(broad.ticks.length).toBeLessThanOrEqual(12);
    expect(broad.startYear).toBeLessThanOrEqual(1700);
    expect(broad.endYear).toBeGreaterThanOrEqual(2026);
    expect(broad.ticks.every((tick) => tick % broad.tickStep === 0)).toBe(true);
  });

  it('formats years as a range, a birth or a death', () => {
    expect(timelineYearsLabel({ birthYear: 1887, deathYear: 1942 })).toBe('1887 – 1942');
    expect(timelineYearsLabel({ birthYear: 1902, deathYear: null })).toBe('b. 1902');
    expect(timelineYearsLabel({ birthYear: null, deathYear: 1951 })).toBe('† 1951');
    expect(timelineYearsLabel({ birthYear: null, deathYear: null })).toBe('');
  });
});

describe('life timeline sheet', () => {
  it('draws bars, ongoing lines to today, birth dots and death diamonds', () => {
    const data = buildTimeline(sample(), TODAY);
    const rendered = renderTimelineSvg(data, { exportedAt: FIXED_DATE });
    const svg = rendered.svg;
    expect(rendered.width).toBe(TIMELINE_WIDTH);
    expect(rendered.width).toBe(2400);
    expect(rendered.height).toBe(timelineHeight(data.entries.length));
    expect(svg).toContain(`viewBox="0 0 ${TIMELINE_WIDTH} ${rendered.height}"`);
    expect(svg).not.toMatch(/NaN|undefined|Infinity/);

    // Header, summary, legend (shapes + colours) and footer.
    expect(svg).toContain('LIFE TIMELINE');
    expect(svg).toContain('Timeline test');
    expect(svg).toContain('6 people of 7 with a birth or death year · 1890–1960 · 3 lifespans · 2 ongoing · 1 single date');
    for (const label of ['Lifespan', 'Ongoing', 'Birth only', 'Death only', 'Living', 'Deceased']) {
      expect(svg).toContain(`>${label}</text>`);
    }
    expect(svg).not.toContain('Single date');
    expect(svg).toContain('Exported 23 December 2026');
    expect(svg).toContain('Rootline · Timeline test');
    // The gradient that fades the open end of ongoing lines and the Today marker.
    expect(svg).toContain('<linearGradient id="timeline-ongoing"');
    expect(svg).toContain('>TODAY</text>');

    // Every dated person has a row; the undated person has none.
    for (const name of ['Ada Lovelace', 'Ben Living', 'Cora OnlyDeath', 'Dan SameYear', 'Fay Loose', 'Gus Later']) {
      expect(svg).toContain(`>${name}</text>`);
    }
    expect(svg).not.toContain('Eve NoDates');
    expect(svg).toContain('>1900 – 1950</text>');
    expect(svg).toContain('>b. 1920</text>');
    expect(svg).toContain('>† 1930</text>');

    // Ada (1900–1950) and Gus (1940–1960) are closed rose bars.
    expect(svg.match(/data-timeline-kind="bar"/g)).toHaveLength(2);
    expect(markWith(svg, 'data-timeline-kind="bar"', 'p_a')).toContain('fill="#B4524F"');
    expect(markWith(svg, 'data-timeline-kind="bar"', 'p_g')).not.toBe('');

    // Ben (b. 1920) and Fay (b. 1890) are living with only a birth year: green lines up to today.
    expect(svg.match(/data-timeline-kind="ongoing"/g)).toHaveLength(2);
    for (const [id, birth] of [
      ['p_b', 1920],
      ['p_f', 1890],
    ] as const) {
      const ongoing = markWith(svg, 'data-timeline-kind="ongoing"', id);
      expect(ongoing).toContain('fill="url(#timeline-ongoing)"');
      const x = Number(/ x="([\d.]+)"/.exec(ongoing)?.[1]);
      const width = Number(/ width="([\d.]+)"/.exec(ongoing)?.[1]);
      expect(x).toBeCloseTo(xPos(data, birth), 1);
      expect(x + width).toBeCloseTo(xPos(data, 2026), 1); // ends exactly on the Today line
    }

    // Single-year rows: Dan (birth only, deceased) is a dot; Cora (death only) is a diamond.
    expect(svg.match(/data-timeline-kind="point"/g)).toHaveLength(2);
    expect(svg.match(/data-point-kind="birth"/g)).toHaveLength(1);
    expect(svg.match(/data-point-kind="death"/g)).toHaveLength(1);
    const danDot = markWith(svg, 'data-point-kind="birth"', 'p_d');
    expect(danDot).toContain('<circle');
    expect(danDot).toContain('fill="#B4524F"');
    expect(Number(/ cx="([\d.]+)"/.exec(danDot)?.[1])).toBeCloseTo(xPos(data, 1905), 1);
    const coraDiamond = markWith(svg, 'data-point-kind="death"', 'p_c');
    expect(coraDiamond).toContain('<rect');
    expect(coraDiamond).toContain('rotate(45');
    expect(coraDiamond).toContain('fill="#B4524F"');
    expect(Number(/ x="([\d.]+)"/.exec(coraDiamond)?.[1])).toBeCloseTo(xPos(data, 1930) - 5, 1);

    // Geometry: closed bar spans exactly birth → death.
    const adaBar = markWith(svg, 'data-timeline-kind="bar"', 'p_a');
    const adaX = Number(/ x="([\d.]+)"/.exec(adaBar)?.[1]);
    const adaW = Number(/ width="([\d.]+)"/.exec(adaBar)?.[1]);
    expect(adaX).toBeCloseTo(xPos(data, 1900), 1);
    expect(adaX + adaW).toBeCloseTo(xPos(data, 1950), 1);

    // Row order follows the timeline entries top to bottom.
    const nameY = (name: string): number =>
      Number(new RegExp(`<text x="88" y="([\\d.]+)"[^>]*>${name}</text>`).exec(svg)?.[1]);
    expect(nameY('Fay Loose')).toBeLessThan(nameY('Ada Lovelace'));
    expect(nameY('Ada Lovelace')).toBeLessThan(nameY('Gus Later'));
    // Rows are evenly spaced by TIMELINE_ROW_HEIGHT.
    expect(nameY('Ada Lovelace') - nameY('Fay Loose')).toBeCloseTo(TIMELINE_ROW_HEIGHT, 1);
  });

  it('keeps a deceased birth-only person as a dot and adds no line or Today axis when nobody is ongoing', () => {
    const data = buildTimeline(
      projectWith([
        person('p_a', 'Ada', 'Lovelace', { deceased: true, birthDate: '1900', deathDate: '1950' }),
        person('p_b', 'Ben', 'BornOnly', { deceased: true, birthDate: '1920' }),
        person('p_c', 'Cora', 'OnlyDeath', { deceased: true, deathDate: '1930' }),
      ]),
      TODAY,
    );
    expect(data.ongoing).toBe(0);
    expect(data.birthOnly).toBe(1);
    // No ongoing line → the axis stops at the data (1950), well before today (2026).
    expect(data.endYear).toBe(1950);
    expect(data.ticks[data.ticks.length - 1]).toBeLessThan(data.todayYear);
    const svg = renderTimelineSvg(data, { exportedAt: FIXED_DATE }).svg;
    expect(svg).not.toContain('data-timeline-kind="ongoing"');
    expect(svg).not.toContain('>TODAY</text>');
    expect(svg).toContain('>b. 1920</text>');
    expect(markWith(svg, 'data-point-kind="birth"', 'p_b')).toContain('<circle');
    expect(markWith(svg, 'data-point-kind="death"', 'p_c')).toContain('rotate(45');
    expect(svg).toContain('3 people of 3 with a birth or death year · 1900–1950 · 1 lifespan · 2 single dates');
  });

  it('grows downwards with repeated year axes for long timelines and is deterministic', () => {
    const people: Person[] = [];
    for (let index = 0; index < TIMELINE_AXIS_ROWS * 2 + 3; index += 1) {
      people.push(
        person(`p_${index}`, `Person${String(index).padStart(2, '0')}`, 'Row', {
          birthDate: String(1900 + index),
          ...(index % 3 === 0 ? { deceased: true, deathDate: String(1950 + index) } : {}),
        }),
      );
    }
    const data = buildTimeline(projectWith(people), TODAY);
    expect(data.entries).toHaveLength(TIMELINE_AXIS_ROWS * 2 + 3);
    const rendered = renderTimelineSvg(data, { exportedAt: FIXED_DATE });
    const bands = Math.floor((data.entries.length - 1) / TIMELINE_AXIS_ROWS);
    expect(bands).toBe(2);
    expect(rendered.height).toBe(timelineHeight(data.entries.length));
    // Each tick label appears once in the header axis and once in every repeated axis band.
    for (const tick of data.ticks) {
      expect(rendered.svg.match(new RegExp(`>${tick}</text>`, 'g'))).toHaveLength(1 + bands);
    }
    expect(rendered.svg).not.toMatch(/NaN|undefined|Infinity/);
    const again = renderTimelineSvg(data, { exportedAt: FIXED_DATE });
    expect(again.svg).toBe(rendered.svg);
  });

  it('escapes XML in names and handles an undated project with a friendly empty sheet', () => {
    const special = buildTimeline(
      projectWith([person('p_x', '<Ada & "Co">', 'Test', { birthDate: '1900', deathDate: '1910' })]),
      TODAY,
    );
    const svg = renderTimelineSvg(special, { exportedAt: FIXED_DATE }).svg;
    expect(svg).not.toContain('<Ada & "Co">');
    expect(svg).toContain('&lt;Ada &amp; &quot;Co&quot;&gt;');

    const empty = buildTimeline(projectWith([person('p_none', 'No', 'Dates')]), TODAY);
    expect(empty.entries).toHaveLength(0);
    expect(empty.ticks).toEqual([]);
    const sheet = renderTimelineSvg(empty, { exportedAt: FIXED_DATE });
    expect(sheet.height).toBe(timelineHeight(0));
    expect(sheet.svg).toContain('No birth or death years yet');
    expect(sheet.svg).not.toContain('data-timeline-kind');
    expect(sheet.svg).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('lays out the 35-person demo as five lifespan bars and thirty ongoing lines up to today', () => {
    const demo = createDemoProject();
    const data = buildTimeline(demo, TODAY);
    expect(data.datedPeople).toBe(35);
    expect(data.lifespans).toBe(5);
    expect(data.ongoing).toBe(30);
    expect(data.birthOnly + data.deathOnly).toBe(0);
    // Today (2026) is after the last recorded year (2020): ongoing lines pull the axis to 2030.
    expect(data.endYear).toBe(2030);
    const rendered = renderTimelineSvg(data, { exportedAt: FIXED_DATE });
    expect(rendered.svg.match(/data-timeline-kind="bar"/g)).toHaveLength(5);
    expect(rendered.svg.match(/data-timeline-kind="ongoing"/g)).toHaveLength(30);
    expect(rendered.svg.match(/data-timeline-kind="point"/g)).toBeNull();
    expect(rendered.height).toBe(timelineHeight(35));
    expect(rendered.svg).toContain('Giuseppe Marchetti');
    expect(rendered.svg).toContain('1918 – 1998');
    expect(rendered.svg).toContain('5 lifespans · 30 ongoing');
    expect(rendered.svg).toContain('>TODAY</text>');
  });
});
