import { describe, expect, it } from 'vitest';
import { createDemoProject } from '../../src/shared/demo';
import { CARD_W, PARTNER_GAP, buildLayout } from '../../src/shared/layout';
import {
  addChild,
  addPartner,
  addStandalonePerson,
  createEmptyProject,
} from '../../src/shared/ops';
import {
  EXPORT_FOOTER_HEIGHT,
  EXPORT_HEADER_HEIGHT,
  estimateTextWidth,
  renderExportSvg,
  renderTreeSvg,
  truncateToWidth,
} from '../../src/shared/render';
import { computeExportPlan } from '../../src/shared/exportPlan';
import { validateProject } from '../../src/shared/validate';

function countMatches(text: string, regex: RegExp): number {
  return (text.match(regex) ?? []).length;
}

describe('SVG rendering', () => {
  const demo = createDemoProject();
  const layout = buildLayout(demo);

  it('returns an empty string for an empty layout', () => {
    const empty = buildLayout({ people: [], unions: [] });
    expect(renderTreeSvg(createDemoProject(), empty)).toBe('');
    expect(renderTreeSvg({ ...demo, people: [], unions: [] }, layout)).toBe('');
  });

  it('renders every person and union on the compact shelves without generation markers', () => {
    const svg = renderTreeSvg(demo, layout, { interactive: true });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain(`viewBox="0 0 ${layout.width} ${layout.height}"`);
    expect(countMatches(svg, /class="rl-node /g)).toBe(35);
    expect(countMatches(svg, /class="rl-node rl-node--living/g)).toBe(30);
    expect(countMatches(svg, /class="rl-node rl-node--deceased/g)).toBe(5);
    expect(countMatches(svg, /class="rl-union"/g)).toBe(layout.unions.length);
    expect(countMatches(svg, /class="rl-gen-marker"/g)).toBe(0);
    expect(svg).not.toContain('GEN I');
    expect(countMatches(svg, /class="rl-quick-menu"/g)).toBe(35);
    expect(svg).toContain('Giuseppe');
    expect(svg).toContain('Marchetti');
    expect(svg).toContain('Jiří');
    expect(svg).toContain('Nováková');
    // Living and deceased cards carry clearly different status classes and colours.
    expect(svg).toContain('rl-node--living');
    expect(svg).toContain('rl-node--deceased');
    expect(svg).toContain('#2E8B68');
    expect(svg).toContain('#B4524F');
    expect(svg).toContain('1918 – 1998');
    expect(svg).toContain('Born 1946');
  });

  it('adds the quick-action button only in interactive mode and a ring only for the selection', () => {
    const clean = renderTreeSvg(demo, layout, { interactive: false });
    expect(clean).not.toContain('rl-quick-menu');
    expect(clean).not.toContain('rl-select-ring');
    const selected = renderTreeSvg(demo, layout, { interactive: true, selectedId: 'demo_elena' });
    expect(countMatches(selected, /rl-select-ring/g)).toBe(1);
    expect(countMatches(selected, /rl-node--selected/g)).toBe(1);
    // The selected person's group specifically carries the class.
    expect(selected).toMatch(/class="rl-node rl-node--living rl-node--selected" data-person-id="demo_elena"/);
  });

  it('draws the side-by-side marriage line and central drop in editor and export SVGs', () => {
    let project = createEmptyProject('Connector render');
    const first = addStandalonePerson(project, { givenName: 'Ada', familyName: 'Line' });
    project = first.project;
    const second = addPartner(project, first.personId, { givenName: 'Bo', familyName: 'Line' });
    project = second.project;
    const child = addChild(project, first.personId, second.personId, { givenName: 'Cyd', familyName: 'Line' });
    project = child.project;
    const localLayout = buildLayout(project);
    const union = localLayout.unions[0];
    expect(union.marriage).not.toBeNull();
    const marriage = union.marriage!;
    expect(marriage.x2 - marriage.x1).toBeCloseTo(PARTNER_GAP, 2);
    const fmt = (value: number) => String(Math.round(value * 100) / 100);
    const path = union.connectorPath;
    // Marriage line between facing edges at card mid-height, then a stem from its exact centre.
    expect(path).toContain(`M ${fmt(marriage.x1)} ${fmt(marriage.y)} L ${fmt(marriage.x2)} ${fmt(marriage.y)}`);
    expect(path).toContain(`M ${fmt(union.anchorX)} ${fmt(marriage.y)} L ${fmt(union.anchorX)}`);
    expect(union.anchorX).toBeCloseTo((marriage.x1 + marriage.x2) / 2, 2);
    const cardA = localLayout.people.get(first.personId)!;
    const cardB = localLayout.people.get(second.personId)!;
    expect(Math.abs(cardA.x - cardB.x)).toBeCloseTo(CARD_W + PARTNER_GAP, 2);
    const expected = `<path class="rl-union" data-union-id="${union.id}" d="${path}"/>`;

    const editorSvg = renderTreeSvg(project, localLayout, { interactive: true });
    expect(editorSvg).toContain(expected);
    expect(editorSvg).not.toContain('M NaN');

    const exportSvg = renderExportSvg(project, localLayout, {
      includeChrome: true,
      exportedAt: new Date(2026, 11, 22),
    });
    expect(exportSvg.svg).toContain(expected);
    const countUnions = (exportSvg.svg.match(/class="rl-union"/g) ?? []).length;
    expect(countUnions).toBe(1);
  });

  it('adds clickable link hit areas in the editor and highlights a selected connection', () => {
    const selectedUnion = layout.unions.find(
      (union) => union.children.length > 0 && union.marriage !== null,
    );
    expect(selectedUnion).toBeDefined();
    const unionId = selectedUnion!.id;

    const editor = renderTreeSvg(demo, layout, { interactive: true });
    expect(countMatches(editor, /class="rl-union-hit"/g)).toBe(layout.unions.length);
    expect(editor).toContain(`class="rl-union-hit" data-union-id="${unionId}"`);

    const highlighted = renderTreeSvg(demo, layout, {
      interactive: true,
      selectedUnionId: unionId,
    });
    expect(countMatches(highlighted, /rl-union--selected/g)).toBe(2); // style rule + one path
    expect(highlighted).toContain(`class="rl-union rl-union--selected" data-union-id="${unionId}"`);
    expect(highlighted).toContain('class="rl-union-halo"');
    const endpoints = new Set([...selectedUnion!.partners, ...selectedUnion!.children]);
    expect(countMatches(highlighted, /class="rl-link-end-ring"/g)).toBe(endpoints.size);

    const clean = renderTreeSvg(demo, layout, {
      interactive: false,
      selectedUnionId: unionId,
    });
    expect(clean).not.toContain('class="rl-union-hit"');
    expect(clean).not.toContain('class="rl-union rl-union--selected"');
    expect(clean).not.toContain('class="rl-link-end-ring"');

    const exported = renderExportSvg(demo, layout, {
      includeChrome: true,
      exportedAt: new Date(2026, 11, 22),
    });
    expect(exported.svg).not.toContain('class="rl-union-hit"');
    expect(exported.svg).not.toContain('class="rl-union rl-union--selected"');
    expect(exported.svg).not.toContain('class="rl-link-end-ring"');
  });

  it('highlights all parent, partner and child connectors of a selected person', () => {
    const personId = 'demo_elena';
    const related = layout.unions
      .filter((union) => union.connectorPath && (union.partners.includes(personId) || union.children.includes(personId)))
      .map((union) => union.id);
    expect(related.length).toBeGreaterThanOrEqual(2);

    const svg = renderTreeSvg(demo, layout, { interactive: true, selectedId: personId });
    const highlightedIds = [...svg.matchAll(/class="rl-union rl-union--selected" data-union-id="([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(new Set(highlightedIds)).toEqual(new Set(related));
    expect(highlightedIds).toHaveLength(related.length);
    expect(countMatches(svg, /class="rl-union-halo"/g)).toBe(related.length);
    // Only a directly selected link rings its endpoints; person selection keeps the person ring.
    expect(countMatches(svg, /class="rl-link-end-ring"/g)).toBe(0);
    expect(countMatches(svg, /class="rl-select-ring"/g)).toBe(1);
    const plain = renderTreeSvg(demo, layout, { interactive: true });
    expect(countMatches(plain, /class="rl-union rl-union--selected"/g)).toBe(0);
  });

  it('is deterministic', () => {
    const a = renderTreeSvg(demo, layout, { interactive: true, selectedId: 'demo_marco' });
    const b = renderTreeSvg(demo, layout, { interactive: true, selectedId: 'demo_marco' });
    expect(a).toBe(b);
  });

  it('escapes every user-controlled text field and attribute', () => {
    const hostile = JSON.parse(JSON.stringify(demo)) as typeof demo;
    hostile.name = '<script>alert("x")</script> & "friends"';
    hostile.people[0].givenName = '<b>A&B</b>';
    hostile.people[0].familyName = '"><script>evil()</script>';
    hostile.people[0].notes = 'not rendered';
    const valid = validateProject(hostile);
    expect(valid.ok).toBe(true);
    const localLayout = buildLayout(hostile);
    const svg = renderTreeSvg(hostile, localLayout, { interactive: true });
    expect(svg).not.toContain('<script>alert');
    expect(svg).not.toContain('<b>A&B</b>');
    expect(svg).not.toContain('"><script>evil');
    expect(svg).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &quot;friends&quot;');
    // The card's family name line gets truncated, but whatever remains must be escaped.
    expect(svg).not.toMatch(/<script>evil/);
    expect(svg).toContain('&lt;b&gt;A&amp;B&lt;/b&gt;');

    const exported = renderExportSvg(hostile, localLayout, {
      includeChrome: true,
      exportedAt: new Date(2026, 11, 22),
    });
    expect(exported.svg).not.toContain('<script>alert');
    expect(exported.svg).not.toContain('<script>evil');
    expect(exported.svg).toContain('&lt;script&gt;');
  });

  it('draws photo portraits through a circular clip and otherwise shows initials', () => {
    const withPhoto = JSON.parse(JSON.stringify(demo)) as typeof demo;
    withPhoto.people[0].photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
    const local = buildLayout(withPhoto);
    const svg = renderTreeSvg(withPhoto, local);
    expect(svg).toContain('href="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB"');
    expect(svg).toContain('clip-path="url(#rl-clip-0)"');
    expect(svg).toContain('<clipPath id="rl-clip-0">');
    expect(countMatches(svg, /<image href=/g)).toBe(1);
    // Giuseppe's initials are no longer rendered as text while a photo exists.
    const plain = renderTreeSvg(demo, local);
    expect(countMatches(plain, /<image href=/g)).toBe(0);
    expect(plain).toContain('>GM<');
  });

  it('fits long names inside the card instead of overflowing', () => {
    const long = JSON.parse(JSON.stringify(demo)) as typeof demo;
    long.people[0].givenName = 'Maximiliana Wolfeschlegelsteinhausenberger';
    long.people[0].familyName = 'von und zu der Pfalzgrafensteiner';
    const local = buildLayout(long);
    const svg = renderTreeSvg(long, local);
    expect(svg).toContain('…');
    // The full name is still available in the hover tooltip, but the visible card text is shortened.
    expect(svg).toContain(`<title>${'Maximiliana Wolfeschlegelsteinhausenberger'} von und zu der Pfalzgrafensteiner`);
    const visibleGiven = /<text class="rl-given"[^>]*>([^<]*)<\/text>/.exec(svg)?.[1] ?? '';
    const visibleFamily = /<text class="rl-family"[^>]*>([^<]*)<\/text>/.exec(svg)?.[1] ?? '';
    expect(visibleGiven.endsWith('…')).toBe(true);
    expect(visibleGiven).not.toContain('Wolfeschlegelsteinhausenberger');
    expect(visibleFamily).not.toContain('PFALZGRAFENSTEINER');
    expect(estimateTextWidth(visibleGiven, 18, -0.15, 'serif')).toBeLessThanOrEqual(136 + 1);
    expect(estimateTextWidth(visibleFamily, 9.5, 1.35, 'sans')).toBeLessThanOrEqual(136 + 1);
    expect(truncateToWidth('Short', 200, 18)).toBe('Short');
    expect(estimateTextWidth('W', 18)).toBeGreaterThan(estimateTextWidth('i', 18));
    const shortened = truncateToWidth('A very long name that will not fit at all', 80, 18, 0, 'serif');
    expect(shortened.endsWith('…')).toBe(true);
    expect(estimateTextWidth(shortened, 18, 0, 'serif')).toBeLessThanOrEqual(80);
  });
});

describe('poster export SVG', () => {
  const demo = createDemoProject();
  const layout = buildLayout(demo);
  const exportedAt = new Date(2026, 11, 22);

  it('wraps the tree with a title, legend and footer', () => {
    const result = renderExportSvg(demo, layout, {
      includeChrome: true,
      exportedAt,
      fontCss: "@font-face{font-family:'Fraunces Variable';src:url(data:font/woff2;base64,AAAA)}",
    });
    expect(result.width).toBe(layout.width);
    expect(result.height).toBe(layout.height + EXPORT_HEADER_HEIGHT + EXPORT_FOOTER_HEIGHT);
    expect(result.headerHeight).toBe(EXPORT_HEADER_HEIGHT);
    expect(result.footerHeight).toBe(EXPORT_FOOTER_HEIGHT);
    expect(result.svg).toContain(`width="${result.width}" height="${result.height}"`);
    expect(result.svg).toContain('The Marchetti–Novák Family (demo)');
    expect(result.svg).toContain('35 people · 4 generations · 30 living · 5 deceased');
    expect(result.svg).toContain('Living');
    expect(result.svg).toContain('Deceased');
    expect(result.svg).toContain('Female');
    expect(result.svg).toContain('Male');
    expect(result.svg).not.toContain('Non-binary');
    expect(result.svg).not.toContain('Unknown');
    expect(result.svg).toContain('Drawn with Rootline');
    expect(result.svg).toContain('Exported 22 December 2026');
    expect(result.svg).toContain("font-family:'Fraunces Variable'");
    expect(result.svg).toContain('FAMILY TREE · ROOTLINE');
    expect(result.svg).toContain(`id="rl-paper"`);
    // Export output never contains editor-only chrome.
    expect(result.svg).not.toContain('rl-quick-menu');
    expect(result.svg).not.toContain('rl-select-ring');
    expect(countMatches(result.svg, /class="rl-node /g)).toBe(35);
    expect(result.svg).toContain(`transform="translate(${result.treeOffsetX} ${result.treeOffsetY})"`);
  });

  it('matches the export planner for both poster and bare exports', () => {
    for (const includeChrome of [true, false]) {
      const result = renderExportSvg(demo, layout, { includeChrome, exportedAt });
      const plan = computeExportPlan(layout, { format: 'png', scale: 2, includeChrome }, {
        maxDim: 28000,
        maxPixels: 120_000_000,
        label: 'desktop',
      });
      expect(result.width).toBe(plan.svgWidth);
      expect(result.height).toBe(plan.svgHeight);
    }
    const bare = renderExportSvg(demo, layout, { includeChrome: false, exportedAt });
    expect(bare.width).toBe(layout.width);
    expect(bare.height).toBe(layout.height);
    expect(bare.svg).toContain('id="rl-paper"');
    expect(bare.svg).not.toContain('Drawn with Rootline');
    expect(bare.svg).not.toContain('FAMILY TREE · ROOTLINE');
    expect(bare.svg).not.toContain('Exported 22 December 2026');
    expect(countMatches(bare.svg, /class="rl-node /g)).toBe(35);
  });

  it('uses a minimum poster width for tiny trees and centres the tree', () => {
    const tiny = JSON.parse(JSON.stringify(demo)) as typeof demo;
    tiny.people = [tiny.people.find((p) => !p.deceased)!];
    tiny.unions = [];
    const tinyLayout = buildLayout(tiny);
    expect(tinyLayout.width).toBeLessThan(1120);
    const result = renderExportSvg(tiny, tinyLayout, { includeChrome: true, exportedAt });
    expect(result.width).toBe(1120);
    expect(result.treeOffsetX).toBe(Math.floor((1120 - tinyLayout.width) / 2));
    expect(result.height).toBe(tinyLayout.height + EXPORT_HEADER_HEIGHT + EXPORT_FOOTER_HEIGHT);
    expect(result.svg).toContain('1 person · 1 generation · 1 living · 0 deceased');
  });

  it('truncates very long poster titles to the available header space', () => {
    const long = JSON.parse(JSON.stringify(demo)) as typeof demo;
    long.name = 'The Extremely Long Family Name of Many Generations and Faraway Places';
    const tiny = { ...long, people: [long.people[0]], unions: [] };
    const tinyLayout = buildLayout(tiny);
    const result = renderExportSvg(tiny, tinyLayout, { includeChrome: true, exportedAt });
    expect(result.svg).toContain('…');
    expect(result.svg).not.toContain('Faraway Places');
  });

  it('drops the paper background for transparent tree exports while keeping chrome optional', () => {
    const exportedAt = new Date('2026-12-22T12:00:00Z');
    const bare = renderExportSvg(demo, layout, {
      includeChrome: false,
      exportedAt,
      transparentBackground: true,
    });
    expect(bare.svg).not.toContain('rl-paper');
    expect(bare.svg).not.toContain('rl-dots');
    expect(bare.svg).not.toContain('<rect x="0" y="0" width="');
    expect(countMatches(bare.svg, /class="rl-node /g)).toBe(35);
    const withChrome = renderExportSvg(demo, layout, {
      includeChrome: true,
      exportedAt,
      transparentBackground: true,
    });
    expect(withChrome.svg).not.toContain('rl-paper');
    expect(withChrome.svg).not.toContain('rl-dots');
    expect(withChrome.svg).toContain('Drawn with Rootline');
    expect(withChrome.svg).toContain('rl-title');
    expect(countMatches(withChrome.svg, /class="rl-node /g)).toBe(35);
    // The default (opaque) SVG poster still paints its paper.
    const opaque = renderExportSvg(demo, layout, { includeChrome: true, exportedAt });
    expect(opaque.svg).toContain('id="rl-paper"');
    expect(opaque.svg).toContain('id="rl-dots"');
  });

});