import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LOCALE,
  getLocale,
  interpolate,
  isLocale,
  messageCatalog,
  resolveLocale,
  setLocale,
  subscribeLocale,
  t,
  tp,
  type MessageKey,
} from '../../src/shared/i18n';
import appEn from '../../src/shared/i18n/messages/app.en';
import apiEn from '../../src/shared/i18n/messages/api.en';
import clientEn from '../../src/shared/i18n/messages/client.en';
import commonEn from '../../src/shared/i18n/messages/common.en';
import datesEn from '../../src/shared/i18n/messages/dates.en';
import editorEn from '../../src/shared/i18n/messages/editor.en';
import exportingEn from '../../src/shared/i18n/messages/exporting.en';
import fanEn from '../../src/shared/i18n/messages/fan.en';
import helpEn from '../../src/shared/i18n/messages/help.en';
import inspectorEn from '../../src/shared/i18n/messages/inspector.en';
import libraryEn from '../../src/shared/i18n/messages/library.en';
import modelEn from '../../src/shared/i18n/messages/model.en';
import opsEn from '../../src/shared/i18n/messages/ops.en';
import relationsEn from '../../src/shared/i18n/messages/relations.en';
import renderEn from '../../src/shared/i18n/messages/render.en';
import serverEn from '../../src/shared/i18n/messages/server.en';
import timelineEn from '../../src/shared/i18n/messages/timeline.en';
import validateEn from '../../src/shared/i18n/messages/validate.en';
import { createDemoProject } from '../../src/shared/demo';
import { buildLayout } from '../../src/shared/layout';
import { renderExportSvg } from '../../src/shared/render';
import { buildAncestorFan, renderFanChartSvg } from '../../src/shared/fanChart';
import { buildTimeline, renderTimelineSvg, timelineYearsLabel } from '../../src/shared/timeline';
import {
  cardLifespan,
  formatClock,
  formatDate,
  formatLongDate,
  formatRelative,
  lifespanText,
} from '../../src/shared/dates';
import { addStandalonePerson, createEmptyProject, linkChild, linkPartner } from '../../src/shared/ops';
import { validateProject } from '../../src/shared/validate';
import { familyToggles } from '../../src/shared/collapse';
import { createApp } from '../../server/app';

const FRAGMENTS: Record<string, Record<string, string>> = {
  api: apiEn,
  app: appEn,
  client: clientEn,
  common: commonEn,
  dates: datesEn,
  editor: editorEn,
  exporting: exportingEn,
  fan: fanEn,
  help: helpEn,
  inspector: inspectorEn,
  library: libraryEn,
  model: modelEn,
  ops: opsEn,
  relations: relationsEn,
  render: renderEn,
  server: serverEn,
  timeline: timelineEn,
  validate: validateEn,
};

const FIXED_DATE = new Date('2026-12-23T12:00:00Z');

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1] as string).sort();
}

afterEach(() => {
  setLocale('en');
  vi.restoreAllMocks();
});

describe('message catalogues', () => {
  it('has the same keys in English and French, with no duplicates across fragments', () => {
    const en = messageCatalog('en');
    const fr = messageCatalog('fr');
    expect(Object.keys(fr).sort()).toEqual(Object.keys(en).sort());

    // No key is defined by two fragments (spreads would silently overwrite one of them).
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const [area, fragment] of Object.entries(FRAGMENTS)) {
      for (const key of Object.keys(fragment)) {
        if (seen.has(key)) duplicates.push(`${key} (${seen.get(key)} + ${area})`);
        seen.set(key, area);
      }
    }
    expect(duplicates).toEqual([]);
    expect(Object.keys(en).length).toBe(seen.size);
    expect(Object.keys(en).length).toBeGreaterThan(150);
  });

  it('has no empty messages and keeps {placeholders} identical across languages', () => {
    const en = messageCatalog('en');
    const fr = messageCatalog('fr');
    const problems: string[] = [];
    for (const key of Object.keys(en) as MessageKey[]) {
      if (!en[key].trim()) problems.push(`${key}: empty English message`);
      if (!fr[key].trim()) problems.push(`${key}: empty French message`);
      if (en[key] === key) problems.push(`${key}: English message equals its key`);
      if (placeholders(en[key]).join(',') !== placeholders(fr[key]).join(',')) {
        problems.push(`${key}: placeholders differ (en: ${placeholders(en[key]).join(',')} / fr: ${placeholders(fr[key]).join(',')})`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('pairs every plural key (_one with _other) in both languages', () => {
    const keys = Object.keys(messageCatalog('en'));
    const missing: string[] = [];
    for (const key of keys) {
      if (key.endsWith('_one') && !keys.includes(`${key.slice(0, -4)}_other`)) missing.push(`missing ${key.slice(0, -4)}_other`);
      if (key.endsWith('_other') && !keys.includes(`${key.slice(0, -6)}_one`)) missing.push(`missing ${key.slice(0, -6)}_one`);
    }
    expect(missing).toEqual([]);
  });

  it('uses typographic apostrophes and French quotes in French messages', () => {
    const fr = messageCatalog('fr');
    const straight: string[] = [];
    for (const [key, value] of Object.entries(fr)) {
      if (key.startsWith('common.lang')) continue; // language names
      if (/'/.test(value)) straight.push(key);
    }
    expect(straight).toEqual([]);
  });
});

describe('translator helpers', () => {
  it('interpolates parameters and leaves unknown placeholders untouched', () => {
    expect(interpolate('Hello {name}, {missing}!', { name: 'Ada' })).toBe('Hello Ada, {missing}!');
    expect(interpolate('No params {x}')).toBe('No params {x}');
    expect(t('fan.title', { name: 'Ada Lovelace' })).toBe('Ancestors of Ada Lovelace');
    expect(t('fan.title', { name: 'Ada Lovelace' })).not.toContain('{name}');
  });

  it('normalises locale input and exposes helpers', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(isLocale('fr')).toBe(true);
    expect(isLocale('de')).toBe(false);
    expect(resolveLocale('FR-ca')).toBe('fr');
    expect(resolveLocale('EN')).toBe('en');
    expect(resolveLocale(undefined, 'fr')).toBe('fr');
    expect(resolveLocale('nonsense', 'fr')).toBe('fr');
    expect(resolveLocale(null)).toBe('en');
  });

  it('switches the active locale and notifies subscribers once per change', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeLocale(listener);
    expect(getLocale()).toBe('en');
    setLocale('fr');
    expect(getLocale()).toBe('fr');
    expect(listener).toHaveBeenCalledTimes(1);
    setLocale('fr');
    expect(listener).toHaveBeenCalledTimes(1);
    setLocale('en');
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    setLocale('fr');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('picks plural forms with each language’s rules (French treats 0 as singular)', () => {
    setLocale('en');
    expect(tp('render.people', 0)).toBe('0 people');
    expect(tp('render.people', 1)).toBe('1 person');
    expect(tp('render.people', 2)).toBe('2 people');
    expect(tp('fan.ancestor', 1, { count: 1 })).toBe('1 ancestor');
    expect(tp('fan.ancestor', 4)).toBe('4 ancestors');

    setLocale('fr');
    expect(tp('render.people', 0)).toBe('0 personne');
    expect(tp('render.people', 1)).toBe('1 personne');
    expect(tp('render.people', 2)).toBe('2 personnes');
    expect(tp('fan.ancestor', 1)).toBe('1 ancêtre');
    expect(tp('fan.ancestor', 4)).toBe('4 ancêtres');
    expect(tp('render.generations', 1)).toBe('1 génération');
    expect(tp('render.generations', 3)).toBe('3 générations');
  });
});

describe('French rendering of shared modules', () => {
  it('localises the demo family title, description and the save clock', () => {
    expect(createDemoProject().name).toBe('The Marchetti–Novák Family (demo)');
    expect(createDemoProject().description).toContain('Four generations');
    expect(formatClock('2026-12-23T20:05:00Z')).toMatch(/^\d{2}:\d{2}$/);

    setLocale('fr');
    const frenchDemo = createDemoProject();
    expect(frenchDemo.name).toBe('La famille Marchetti–Novák (démo)');
    expect(frenchDemo.description).toContain('Quatre générations');
    expect(createDemoProject('Mon arbre').name).toBe('Mon arbre');
    expect(formatClock('2026-12-23T20:05:00Z')).toMatch(/^\d{2}:\d{2}$/);
    expect(formatClock('2026-12-23T20:05:00Z')).not.toMatch(/AM|PM/i);
  });

  it('formats dates, lifespans and relative times in French', () => {
    setLocale('fr');
    expect(formatDate('1952-04-12')).toBe('12 avr. 1952');
    expect(formatDate('1952-04')).toBe('avr. 1952');
    expect(formatDate('1952')).toBe('1952');
    expect(formatDate('vers 1890')).toBe('vers 1890');
    expect(formatLongDate(new Date(2026, 11, 22))).toBe('22 décembre 2026');

    const now = new Date('2026-12-23T12:00:00Z');
    expect(formatRelative(new Date(now.getTime() - 20_000).toISOString(), now)).toBe('à l’instant');
    expect(formatRelative(new Date(now.getTime() - 5 * 60_000).toISOString(), now)).toBe('il y a 5 min');
    expect(formatRelative(new Date(now.getTime() - 3 * 3_600_000).toISOString(), now)).toBe('il y a 3 h');
    expect(formatRelative(new Date(now.getTime() - 26 * 3_600_000).toISOString(), now)).toBe('hier');
    expect(formatRelative(new Date(now.getTime() - 4 * 86_400_000).toISOString(), now)).toBe('il y a 4 jours');

    const mary = { deceased: false, gender: 'female' as const, birthDate: '1922-06-08', deathDate: '' };
    const john = { deceased: true, gender: 'male' as const, birthDate: '1918-03-14', deathDate: '1998-11-02' };
    const ada = { deceased: true, gender: 'female' as const, birthDate: '1918-03-14', deathDate: '1998-11-02' };
    const unknown = { deceased: true, gender: 'male' as const, birthDate: '', deathDate: '' };
    expect(cardLifespan(mary)).toBe('Née en 1922');
    expect(cardLifespan(john)).toBe('1918 – 1998');
    expect(cardLifespan(unknown)).toBe('Décédé');
    expect(lifespanText(john)).toBe('14 mars 1918 – 2 nov. 1998');
    expect(lifespanText(ada)).toBe('14 mars 1918 – 2 nov. 1998');
    expect(lifespanText({ deceased: true, gender: 'female', birthDate: '1918-03-14', deathDate: '' })).toBe('Née le 14 mars 1918');
    expect(lifespanText({ deceased: true, gender: 'male', birthDate: '', deathDate: '1998-11-02' })).toBe('Décédé le 2 nov. 1998');
    expect(lifespanText(mary)).toBe('Née le 8 juin 1922');
    expect(lifespanText({ deceased: false, gender: 'male', birthDate: '', deathDate: '' })).toBe('Vivant');
  });

  it('renders the poster, fan chart and timeline chrome in French', () => {
    const demo = createDemoProject();
    const layout = buildLayout(demo, 'generations');
    setLocale('fr');
    const poster = renderExportSvg(demo, layout, { exportedAt: FIXED_DATE }).svg;
    expect(poster).toContain('ARBRE GÉNÉALOGIQUE · ROOTLINE');
    expect(poster).toContain('35 personnes · 4 générations · 30 vivants · 5 décédés');
    expect(poster).toContain('Vivants');
    expect(poster).toContain('Décédés');
    expect(poster).toContain('Femmes');
    expect(poster).toContain('Hommes');
    expect(poster).toContain('Dessiné avec Rootline');
    expect(poster).toContain('Exporté le 23 décembre 2026');
    expect(poster).not.toContain('Living');
    expect(poster).not.toContain('Exported');
    // Person cards use French lifespan wording.
    expect(poster).toContain('Née en 1946');
    expect(poster).toContain('Né en 1948');

    const fan = buildAncestorFan(demo, 'demo_luca');
    const fanSvg = renderFanChartSvg(fan, { exportedAt: FIXED_DATE }).svg;
    expect(fanSvg).toContain('ÉVENTAIL DES ANCÊTRES');
    expect(fanSvg).toContain('Ancêtres de Luca Novák');
    expect(fanSvg).toContain('2 générations · 6 ancêtres');
    expect(fanSvg).toContain('Côté paternel');
    expect(fanSvg).toContain('Côté maternel');
    expect(fanSvg).toContain('Non renseigné');
    expect(fanSvg).toContain('Exporté le 23 décembre 2026');
    expect(fanSvg).not.toContain('Dad’s side');

    const timeline = buildTimeline(demo, { today: FIXED_DATE });
    const sheet = renderTimelineSvg(timeline, { exportedAt: FIXED_DATE });
    expect(sheet.svg).toContain('FRISE CHRONOLOGIQUE');
    expect(sheet.svg).toContain('35 personnes sur 35 avec une année de naissance ou de décès · 1918–2020 · 5 durées de vie · 30 en cours');
    expect(sheet.svg).toContain('Durée de vie');
    expect(sheet.svg).toContain('En cours');
    expect(sheet.svg).toContain('Naissance seule');
    expect(sheet.svg).toContain('Décès seul');
    expect(sheet.svg).not.toContain('Date unique');
    expect(sheet.svg).toContain('AUJOURD’HUI');
    expect(sheet.svg).toContain('Exporté le 23 décembre 2026');
    expect(sheet.svg).toContain('>n. 1946</text>');
    expect(sheet.svg).not.toContain('TODAY');
    // The thirty living people born-only draw French-friendly ongoing lines to today.
    expect(sheet.svg.match(/data-timeline-kind="ongoing"/g)).toHaveLength(30);
    // A death-only row keeps the diamond marker and the † label in French.
    const frenchDeaths = renderTimelineSvg(
      buildTimeline(
        {
          ...createEmptyProject('Vide'),
          people: [
            {
              id: 'p_only_death',
              givenName: 'Cora',
              familyName: 'Décès',
              gender: 'female',
              deceased: true,
              birthDate: '',
              deathDate: '1951',
              birthPlace: '',
              deathPlace: '',
              occupation: '',
              notes: '',
              photo: '',
              createdAt: '2025-01-01T10:00:00.000Z',
            },
          ],
          unions: [],
        },
        { today: FIXED_DATE },
      ),
      { exportedAt: FIXED_DATE },
    ).svg;
    expect(frenchDeaths).toContain('>† 1951</text>');
    expect(frenchDeaths).toContain('data-point-kind="death"');
    expect(frenchDeaths).toContain('1 date seule');
    expect(frenchDeaths).not.toContain('data-timeline-kind="ongoing"');
    expect(timelineYearsLabel({ birthYear: 1900, deathYear: 1950 })).toBe('1900 – 1950');
    expect(timelineYearsLabel({ birthYear: 1902, deathYear: null })).toBe('n. 1902');
    expect(timelineYearsLabel({ birthYear: null, deathYear: 1951 })).toBe('† 1951');

    const empty = renderTimelineSvg(buildTimeline(createEmptyProject('Vide')), { exportedAt: FIXED_DATE }).svg;
    expect(empty).toContain('Aucune année de naissance ou de décès');

    // The fold-control titles are translated too.
    const folded = { ...demo, collapsedFamilies: [['demo_giuseppe', 'demo_rosa'].sort().join('+')] };
    const toggles = familyToggles(folded, buildLayout(folded, 'generations'));
    expect(toggles.length).toBeGreaterThan(0);
    expect(toggles.some((toggle) => toggle.title.startsWith('Afficher ') || toggle.title.startsWith('Masquer les enfants'))).toBe(true);
  });

  it('reports model and validation errors in French', () => {
    setLocale('fr');
    let project = createEmptyProject('Essai');
    const a = addStandalonePerson(project, { givenName: 'Ada', familyName: 'Lovelace', gender: 'female' });
    project = a.project;
    const b = addStandalonePerson(project, { givenName: 'Ben', familyName: 'Lovelace', gender: 'male' });
    project = b.project;

    expect(() => linkPartner(project, a.personId, a.personId)).toThrow('Une personne ne peut pas être son propre partenaire.');
    project = linkPartner(project, a.personId, b.personId).project;
    expect(() => linkPartner(project, a.personId, b.personId)).toThrow('Ada Lovelace et Ben Lovelace sont déjà partenaires.');
    const child = addStandalonePerson(project, { givenName: 'Cora', familyName: 'Lovelace', gender: 'female' });
    project = linkChild(child.project, a.personId, b.personId, child.personId).project;
    expect(() => linkChild(project, a.personId, b.personId, child.personId)).toThrow(
      'Cora Lovelace a déjà des parents dans cet arbre. Supprimez d’abord ce lien pour le déplacer.',
    );

    const missingName = validateProject({ ...createEmptyProject('X'), name: '' });
    expect(missingName.ok).toBe(false);
    if (!missingName.ok) expect(missingName.error).toBe('Nom du projet : champ obligatoire.');
    const badGender = validateProject({
      ...createEmptyProject('X'),
      people: [{ ...a.project.people[0], id: 'p_1', gender: 'robot' }],
    });
    expect(badGender.ok).toBe(false);
    if (!badGender.ok) expect(badGender.error).toContain('le sexe doit être masculin ou féminin');
    const badId = validateProject({ ...createEmptyProject('X'), id: '' });
    expect(badId.ok).toBe(false);
    if (!badId.ok) expect(badId.error).toBe('Projet : identifiant manquant ou invalide.');
  });

  it('answers API errors in the language requested by the X-Rootline-Locale header', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rootline-i18n-'));
    try {
      const app = createApp({ dataDir: path.join(root, 'data') });
      // Default (no header, test process boots in English): English message.
      const en = await request(app).get('/api/projects/fam_missing').expect(404);
      expect(en.body.error).toBe('Project not found.');
      // Header asks for French: French message.
      const fr = await request(app).get('/api/projects/fam_missing').set('X-Rootline-Locale', 'fr').expect(404);
      expect(fr.body.error).toBe('Projet introuvable.');
      // Another language falls back to the server default.
      const other = await request(app).get('/api/projects/fam_missing').set('X-Rootline-Locale', 'de').expect(404);
      expect(other.body.error).toBe('Project not found.');
      // Unknown API route and invalid JSON error are localised too.
      const route = await request(app).get('/api/nope').set('X-Rootline-Locale', 'fr').expect(404);
      expect(route.body.error).toBe('Route d’API introuvable.');
      const badJson = await request(app)
        .post('/api/projects')
        .set('X-Rootline-Locale', 'fr')
        .set('Content-Type', 'application/json')
        .send('{not json')
        .expect(400);
      expect(badJson.body.error).toBe('Le corps de la requête n’est pas un JSON valide.');
      // Creating with a missing name and duplicate copy naming in French.
      const created = await request(app)
        .post('/api/projects')
        .set('X-Rootline-Locale', 'fr')
        .send({ name: 'Famille Test' })
        .expect(201);
      expect(created.body.project.name).toBe('Famille Test');
      const invalid = await request(app)
        .post('/api/projects')
        .set('X-Rootline-Locale', 'fr')
        .send({ name: '' })
        .expect(400);
      expect(invalid.body.error).toBe('Donnez un nom à votre arbre généalogique (1 à 100 caractères).');
      const copy = await request(app)
        .post(`/api/projects/${created.body.project.id}/duplicate`)
        .set('X-Rootline-Locale', 'fr')
        .expect(201);
      expect(copy.body.project.name).toBe('Famille Test (copie)');
      const copy2 = await request(app)
        .post(`/api/projects/${created.body.project.id}/duplicate`)
        .set('X-Rootline-Locale', 'fr')
        .expect(201);
      expect(copy2.body.project.name).toBe('Famille Test (copie 2)');
      // After the French requests the server is back to its default (English) for plain calls.
      const again = await request(app).get('/api/projects/fam_missing').expect(404);
      expect(again.body.error).toBe('Project not found.');
      expect(getLocale()).toBe('en');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
