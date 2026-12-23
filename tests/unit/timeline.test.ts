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
  timelineYearsLabel,
} from '../../src/shared/timeline';
import type { FamilyProject, Person } from '../../src/shared/types';

const FIXED_DATE = new Date('2026-12-23T12:00:00Z');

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

/** Six dated people plus one without any year. */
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

describe('life timeline data', () => {
  it('keeps only people with a birth and/or death year and orders them by year, then name', () => {
    const data = buildTimeline(sample());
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
    expect(data.birthOnly).toBe(2); // Fay, Ben
    expect(data.deathOnly).toBe(1); // Cora
  });

  it('builds a tidy axis covering the data and picks a readable tick step', () => {
    const data = buildTimeline(sample());
    expect(data.minYear).toBe(1890);
    expect(data.maxYear).toBe(1960);
    expect(data.tickStep).toBe(10);
    expect(data.startYear).toBe(1890);
    expect(data.endYear).toBe(1960);
    expect(data.ticks).toEqual([1890, 1900, 1910, 1920, 1930, 1940, 1950, 1960]);

    // A single dated person still gets a two-tick axis of the same year pair.
    const single = projectWith([person('p_only', 'Solo', 'One', { birthDate: '1900' })]);
    const one = buildTimeline(single);
    expect(one.startYear).toBe(1900);
    expect(one.endYear).toBeGreaterThan(one.startYear);
    expect(one.ticks.length).toBeGreaterThanOrEqual(2);
    expect(one.ticks).toContain(1900);

    // A wide range switches to larger steps and stays within the tick budget.
    const wide = projectWith([
      person('p_old', 'Old', 'One', { deceased: true, birthDate: '1700', deathDate: '1760' }),
      person('p_new', 'New', 'One', { birthDate: '2020' }),
    ]);
    const broad = buildTimeline(wide);
    expect(broad.ticks.length).toBeLessThanOrEqual(12);
    expect(broad.startYear).toBeLessThanOrEqual(1700);
    expect(broad.endYear).toBeGreaterThanOrEqual(2020);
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
  it('draws a bar for a lifespan and a dot for a single date, positioned by year', () => {
    const data = buildTimeline(sample());
    const rendered = renderTimelineSvg(data, { exportedAt: FIXED_DATE });
    expect(rendered.width).toBe(TIMELINE_WIDTH);
    expect(rendered.width).toBe(2400);
    expect(rendered.height).toBe(timelineHeight(data.entries.length));
    expect(rendered.svg).toContain(`viewBox="0 0 ${TIMELINE_WIDTH} ${rendered.height}"`);
    expect(rendered.svg).not.toMatch(/NaN|undefined|Infinity/);

    // Header, summary, legend and footer.
    expect(rendered.svg).toContain('LIFE TIMELINE');
    expect(rendered.svg).toContain('Timeline test');
    expect(rendered.svg).toContain('6 people of 7 with a birth or death year · 1890–1960');
    expect(rendered.svg).toContain('3 lifespans, 3 single dates');
    expect(rendered.svg).toContain('Single date');
    expect(rendered.svg).toContain('Exported 23 December 2026');
    expect(rendered.svg).toContain('Rootline · Timeline test');

    // Every dated person has a row; the undated person has none.
    for (const name of ['Ada Lovelace', 'Ben Living', 'Cora OnlyDeath', 'Dan SameYear', 'Fay Loose', 'Gus Later']) {
      expect(rendered.svg).toContain(`>${name}</text>`);
    }
    expect(rendered.svg).not.toContain('Eve NoDates');
    expect(rendered.svg).toContain('>1900 – 1950</text>');
    expect(rendered.svg).toContain('>b. 1920</text>');
    expect(rendered.svg).toContain('>† 1930</text>');

    // Ada (1900–1950) and Gus (1940–1960) are bars; Ben, Cora, Dan and Fay are single dots.
    const bars = rendered.svg.match(/<rect [^>]*data-timeline-kind="bar"[^>]*>/g) ?? [];
    const dots = rendered.svg.match(/<circle [^>]*data-timeline-kind="point"[^>]*>/g) ?? [];
    expect(bars).toHaveLength(2);
    expect(dots).toHaveLength(4);
    expect(bars.some((bar) => bar.includes('data-person-id="p_a"'))).toBe(true);
    expect(bars.some((bar) => bar.includes('data-person-id="p_g"'))).toBe(true);
    expect(bars.some((bar) => bar.includes('data-person-id="p_d"'))).toBe(false);
    expect(dots.some((dot) => dot.includes('data-person-id="p_d"'))).toBe(true);

    // Geometry: x = plot left + (year - start) / (end - start) * plot width.
    const xOf = (year: number): number =>
      TIMELINE_PLOT_LEFT + ((year - data.startYear) / (data.endYear - data.startYear)) * (TIMELINE_PLOT_RIGHT - TIMELINE_PLOT_LEFT);
    const adaBar = bars.find((bar) => bar.includes('data-person-id="p_a"')) as string;
    const adaX = Number(/ x="([\d.]+)"/.exec(adaBar)?.[1]);
    const adaW = Number(/ width="([\d.]+)"/.exec(adaBar)?.[1]);
    expect(adaX).toBeCloseTo(xOf(1900), 1);
    expect(adaX + adaW).toBeCloseTo(xOf(1950), 1);

    const benDot = dots.find((dot) => dot.includes('data-person-id="p_b"')) as string;
    expect(Number(/ cx="([\d.]+)"/.exec(benDot)?.[1])).toBeCloseTo(xOf(1920), 1);
    // Living people get the green dot, deceased people the rose one.
    expect(benDot).toContain('fill="#2E8B68"');
    const coraDot = dots.find((dot) => dot.includes('data-person-id="p_c"')) as string;
    expect(coraDot).toContain('fill="#B4524F"');
    expect(Number(/ cx="([\d.]+)"/.exec(coraDot)?.[1])).toBeCloseTo(xOf(1930), 1);

    // Row order follows the timeline entries top to bottom.
    const nameY = (name: string): number =>
      Number(new RegExp(`<text x="88" y="([\\d.]+)"[^>]*>${name}</text>`).exec(rendered.svg)?.[1]);
    expect(nameY('Fay Loose')).toBeLessThan(nameY('Ada Lovelace'));
    expect(nameY('Ada Lovelace')).toBeLessThan(nameY('Gus Later'));
    // Rows are evenly spaced by TIMELINE_ROW_HEIGHT.
    expect(nameY('Ada Lovelace') - nameY('Fay Loose')).toBeCloseTo(TIMELINE_ROW_HEIGHT, 1);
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
    const data = buildTimeline(projectWith(people));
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
    );
    const svg = renderTimelineSvg(special, { exportedAt: FIXED_DATE }).svg;
    expect(svg).not.toContain('<Ada & "Co">');
    expect(svg).toContain('&lt;Ada &amp; &quot;Co&quot;&gt;');

    const empty = buildTimeline(projectWith([person('p_none', 'No', 'Dates')]));
    expect(empty.entries).toHaveLength(0);
    expect(empty.ticks).toEqual([]);
    const sheet = renderTimelineSvg(empty, { exportedAt: FIXED_DATE });
    expect(sheet.height).toBe(timelineHeight(0));
    expect(sheet.svg).toContain('No birth or death years yet');
    expect(sheet.svg).not.toContain('data-timeline-kind');
    expect(sheet.svg).not.toMatch(/NaN|undefined|Infinity/);
  });

  it('lays out the 35-person demo as five lifespan bars and thirty single-date dots', () => {
    const demo = createDemoProject();
    const data = buildTimeline(demo);
    expect(data.datedPeople).toBe(35);
    expect(data.lifespans).toBe(5);
    expect(data.birthOnly + data.deathOnly).toBe(30);
    const rendered = renderTimelineSvg(data, { exportedAt: FIXED_DATE });
    expect(rendered.svg.match(/data-timeline-kind="bar"/g)).toHaveLength(5);
    expect(rendered.svg.match(/data-timeline-kind="point"/g)).toHaveLength(30);
    expect(rendered.height).toBe(timelineHeight(35));
    expect(rendered.svg).toContain('Giuseppe Marchetti');
    expect(rendered.svg).toContain('1918 – 1998');
  });
});
