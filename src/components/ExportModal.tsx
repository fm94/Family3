import { useMemo, useState } from 'react';
import type { FamilyProject, Person } from '../shared/types';
import type { FamilyLayout } from '../shared/layout';
import type { ExportFormat } from '../shared/exportPlan';
import { computeExportPlan } from '../shared/exportPlan';
import { Modal } from './Modal';
import { Icon, type IconName } from './Icon';
import {
  detectRasterLimits,
  downloadBlob,
  exportFamilyTree,
  exportFanChart,
  exportTimeline,
  type ExportResult,
} from '../lib/exportClient';
import {
  FAN_CHART_HEIGHT,
  FAN_CHART_WIDTH,
  buildAncestorFan,
  type FanGenerationsOption,
} from '../shared/fanChart';
import { TIMELINE_WIDTH, buildTimeline, timelineHeight } from '../shared/timeline';
import { displayName, initialsOf } from '../shared/model';
import { cardLifespan } from '../shared/dates';

interface ExportModalProps {
  project: FamilyProject;
  layout: FamilyLayout;
  /** Selected editor person (if any) becomes the initial fan-chart focus. */
  initialFanPersonId?: string | null;
  onClose: () => void;
  onExported: (result: ExportResult) => void;
}

interface FormatOption {
  id: ExportFormat;
  title: string;
  description: string;
  icon: IconName;
}

const FORMATS: FormatOption[] = [
  { id: 'png', title: 'PNG image', description: 'Crisp, shareable image for screens, slides or printing.', icon: 'image' },
  { id: 'pdf', title: 'PDF poster', description: 'One large-format page, ready to print or archive.', icon: 'fileText' },
  { id: 'svg', title: 'SVG vector', description: 'Infinitely scalable and editable in design tools.', icon: 'code' },
];

const SCALES = [
  { value: 1, label: '1×', hint: 'Standard' },
  { value: 2, label: '2×', hint: 'High' },
  { value: 3, label: '3×', hint: 'Maximum' },
];

export function ExportModal({ project, layout, initialFanPersonId, onClose, onExported }: ExportModalProps) {
  const [view, setView] = useState<'tree' | 'fan' | 'timeline'>('tree');
  const [format, setFormat] = useState<ExportFormat>('png');
  const [scale, setScale] = useState(2);
  const [includeChrome, setIncludeChrome] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fanGenerations, setFanGenerations] = useState<FanGenerationsOption>('all');
  const initialFocusId =
    initialFanPersonId && project.people.some((person) => person.id === initialFanPersonId)
      ? initialFanPersonId
      : (project.people[0]?.id ?? '');
  const [focusPersonId, setFocusPersonId] = useState<string>(initialFocusId);
  const [personQuery, setPersonQuery] = useState<string>(() => {
    const initial = project.people.find((person) => person.id === initialFocusId);
    return initial ? displayName(initial) : '';
  });
  const [pickerOpen, setPickerOpen] = useState(false);

  const limits = useMemo(() => detectRasterLimits(), []);
  const treePlans = useMemo(
    () => ({
      png: computeExportPlan(layout, { format: 'png', scale, includeChrome }, limits),
      pdf: computeExportPlan(layout, { format: 'pdf', scale, includeChrome }, limits),
      svg: computeExportPlan(layout, { format: 'svg', scale: 1, includeChrome }, limits),
    }),
    [layout, scale, includeChrome, limits],
  );
  const fanPlans = useMemo(() => {
    const fanLayout = { width: FAN_CHART_WIDTH, height: FAN_CHART_HEIGHT };
    return {
      png: computeExportPlan(fanLayout, { format: 'png', scale, includeChrome: false }, limits),
      pdf: computeExportPlan(fanLayout, { format: 'pdf', scale, includeChrome: false }, limits),
      svg: computeExportPlan(fanLayout, { format: 'svg', scale: 1, includeChrome: false }, limits),
    };
  }, [scale, limits]);
  const timelineData = useMemo(() => buildTimeline(project), [project]);
  const timelinePlans = useMemo(() => {
    const timelineLayout = { width: TIMELINE_WIDTH, height: timelineHeight(timelineData.entries.length) };
    return {
      png: computeExportPlan(timelineLayout, { format: 'png', scale, includeChrome: false }, limits),
      pdf: computeExportPlan(timelineLayout, { format: 'pdf', scale, includeChrome: false }, limits),
      svg: computeExportPlan(timelineLayout, { format: 'svg', scale: 1, includeChrome: false }, limits),
    };
  }, [timelineData.entries.length, scale, limits]);
  const plans = view === 'fan' ? fanPlans : view === 'timeline' ? timelinePlans : treePlans;
  const plan = plans[format];

  const focusPerson = useMemo(
    () => project.people.find((person) => person.id === focusPersonId) ?? null,
    [project.people, focusPersonId],
  );
  const fanData = useMemo(() => {
    if (!focusPersonId || !project.people.some((person) => person.id === focusPersonId)) return null;
    try {
      return buildAncestorFan(project, focusPersonId, { generations: fanGenerations });
    } catch {
      return null;
    }
  }, [project, focusPersonId, fanGenerations]);
  const filteredPeople = useMemo(() => {
    const query = personQuery.trim().toLowerCase();
    const matches = project.people.filter((person) => {
      if (!query) return true;
      const name = displayName(person).toLowerCase();
      return (
        name.includes(query) ||
        person.givenName.toLowerCase().includes(query) ||
        person.familyName.toLowerCase().includes(query)
      );
    });
    return [...matches].sort((a, b) => displayName(a).localeCompare(displayName(b))).slice(0, 60);
  }, [project.people, personQuery]);
  const canExport =
    view === 'fan' ? fanData !== null : view === 'timeline' ? timelineData.entries.length > 0 : !layout.empty;

  const choosePerson = (person: Person): void => {
    setFocusPersonId(person.id);
    setPersonQuery(displayName(person));
    setPickerOpen(false);
    setError(null);
  };


  const formatMetric = (id: ExportFormat): string => {
    const candidate = plans[id];
    if (id === 'svg') return `${candidate.svgWidth.toLocaleString()} × ${candidate.svgHeight.toLocaleString()} units`;
    if (id === 'pdf') {
      const wIn = (candidate.pdfPageWidthPt / 72).toFixed(1);
      const hIn = (candidate.pdfPageHeightPt / 72).toFixed(1);
      return `${wIn} × ${hIn} in · ~${Math.round(candidate.pdfDpi)} DPI`;
    }
    return `${candidate.pixelWidth.toLocaleString()} × ${candidate.pixelHeight.toLocaleString()} px`;
  };

  const handleExport = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setProgress('Preparing export…');
    try {
      if (view === 'fan') {
        if (!fanData) throw new Error('Choose a person to centre the fan chart first.');
        const result = await exportFanChart(
          fanData,
          { format, scale, includeChrome: false },
          { onProgress: setProgress },
        );
        downloadBlob(result.blob, result.filename);
        onExported(result);
        return;
      }
      if (view === 'timeline') {
        const result = await exportTimeline(
          project,
          { format, scale, includeChrome: false },
          { onProgress: setProgress },
        );
        downloadBlob(result.blob, result.filename);
        onExported(result);
        return;
      }
      const result = await exportFamilyTree(
        project,
        layout,
        { format, scale, includeChrome },
        { onProgress: setProgress },
      );
      downloadBlob(result.blob, result.filename);
      onExported(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The export could not be completed.');
      setBusy(false);
    }
  };

  const formatName = format === 'png' ? 'PNG' : format === 'pdf' ? 'PDF' : 'SVG';
  const exportLabel =
    view === 'fan'
      ? `Export fan ${formatName}`
      : view === 'timeline'
        ? `Export timeline ${formatName}`
        : `Export ${formatName}`;

  return (
    <Modal
      title={
        view === 'fan'
          ? 'Export an ancestor fan chart'
          : view === 'timeline'
            ? 'Export a life timeline'
            : 'Export your family tree'
      }
      eyebrow={view === 'fan' ? 'ANCESTOR FAN' : view === 'timeline' ? 'LIFE TIMELINE' : 'KEEP A COPY'}
      subtitle={
        view === 'fan'
          ? 'Pick any person in the tree. We trace their parents, grandparents and earlier ancestors up every branch, then draw a keepsake fan with Dad’s side on the left and Mom’s side on the right.'
          : view === 'timeline'
            ? 'Everyone with a recorded birth or death year lines up on one shared year axis: a dot when only one date is known, a bar from birth to death when both are.'
            : 'Choose a format and quality. Everything is rendered right here in your browser — nothing leaves your server.'
      }
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      className="export-modal"
    >
      <div className="export-body">
        <div className="export-view-tabs" role="tablist" aria-label="What to export">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'tree'}
            className={`export-view-tab ${view === 'tree' ? 'is-active' : ''}`}
            data-testid="export-view-tree"
            onClick={() => {
              setView('tree');
              setError(null);
            }}
            disabled={busy}
          >
            <Icon name="focus" size={16} />
            Whole family tree
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'fan'}
            className={`export-view-tab ${view === 'fan' ? 'is-active' : ''}`}
            data-testid="export-view-fan"
            onClick={() => {
              setView('fan');
              setError(null);
            }}
            disabled={busy}
          >
            <Icon name="sparkles" size={16} />
            Ancestor fan chart
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'timeline'}
            className={`export-view-tab ${view === 'timeline' ? 'is-active' : ''}`}
            data-testid="export-view-timeline"
            onClick={() => {
              setView('timeline');
              setError(null);
            }}
            disabled={busy}
          >
            <Icon name="calendar" size={16} />
            Life timeline
          </button>
        </div>

        {view === 'timeline' && (
          <fieldset className="export-fieldset">
            <legend className="field-label">What goes on the timeline</legend>
            <div className="fan-summary" data-testid="timeline-summary">
              {timelineData.entries.length === 0
                ? 'No birth or death years recorded yet — add a year to someone in the tree and they will line up here.'
                : `${timelineData.datedPeople} of ${timelineData.totalPeople} people have a birth or death year · ${timelineData.minYear}–${timelineData.maxYear} · ${timelineData.lifespans} lifespan${timelineData.lifespans === 1 ? '' : 's'} (bar) and ${timelineData.birthOnly + timelineData.deathOnly} single date${timelineData.birthOnly + timelineData.deathOnly === 1 ? '' : 's'} (dot)`}
            </div>
            {timelineData.entries.length === 0 && (
              <p className="export-note export-note--tight">
                Add birth or death years to people in the editor, then come back to export the timeline.
              </p>
            )}
          </fieldset>
        )}

        {view === 'fan' && (
          <fieldset className="export-fieldset fan-export-fieldset">
            <legend className="field-label">Person at the centre</legend>
            <div className="fan-picker">
              <div className="fan-picker-field">
                <Icon name="search" size={17} />
                <input
                  type="text"
                  role="combobox"
                  aria-expanded={pickerOpen}
                  aria-controls="fan-person-list"
                  aria-autocomplete="list"
                  aria-label="Person at the centre"
                  data-testid="fan-person-input"
                  placeholder="Search a person by name…"
                  autoComplete="off"
                  value={personQuery}
                  onChange={(event) => {
                    const next = event.target.value;
                    setPersonQuery(next);
                    setPickerOpen(true);
                    setError(null);
                    if (!focusPerson || next.trim().toLowerCase() !== displayName(focusPerson).toLowerCase()) {
                      setFocusPersonId('');
                    }
                  }}
                  onFocus={() => setPickerOpen(true)}
                  onBlur={() => window.setTimeout(() => setPickerOpen(false), 120)}
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowDown') {
                      event.preventDefault();
                      setPickerOpen(true);
                    } else if (event.key === 'Enter' && pickerOpen && filteredPeople.length > 0) {
                      event.preventDefault();
                      choosePerson(filteredPeople[0] as Person);
                    } else if (event.key === 'Escape' && pickerOpen) {
                      event.preventDefault();
                      event.stopPropagation();
                      setPickerOpen(false);
                    }
                  }}
                />
                {focusPerson && (
                  <span className="fan-picker-avatar" aria-hidden="true">
                    {focusPerson.photo ? <img src={focusPerson.photo} alt="" /> : initialsOf(focusPerson)}
                  </span>
                )}
              </div>
              {pickerOpen && (
                <div
                  className="fan-picker-list"
                  id="fan-person-list"
                  role="listbox"
                  onMouseDown={(event) => event.preventDefault()}
                >
                  {filteredPeople.length === 0 ? (
                    <div className="fan-picker-empty">No people match “{personQuery.trim()}”.</div>
                  ) : (
                    filteredPeople.map((person) => (
                      <button
                        key={person.id}
                        type="button"
                        role="option"
                        aria-selected={person.id === focusPersonId}
                        className={`fan-picker-option ${person.id === focusPersonId ? 'is-selected' : ''}`}
                        data-testid={`fan-person-option-${person.id}`}
                        onClick={() => choosePerson(person)}
                      >
                        <span className="fan-picker-option-avatar" aria-hidden="true">
                          {person.photo ? <img src={person.photo} alt="" /> : initialsOf(person)}
                        </span>
                        <span className="fan-picker-option-text">
                          <strong>{displayName(person)}</strong>
                          <small>{cardLifespan(person)}</small>
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
            <div className="fan-picker-row">
              <div className="fan-summary" data-testid="fan-summary">
                {focusPerson
                  ? fanData
                    ? fanData.generations === 0
                      ? 'No recorded parents yet — the fan will show this person at the centre.'
                      : `${fanData.generations} generation${fanData.generations === 1 ? '' : 's'} above · ${fanData.totalAncestors} ancestor${fanData.totalAncestors === 1 ? '' : 's'}${fanData.truncated ? ' · deepest branches capped' : ''}`
                    : 'Search and pick a person from the list.'
                  : 'Search and pick a person from the list.'}
              </div>
              <label className="fan-depth-control">
                <span>Generations</span>
                <select
                  data-testid="fan-depth-select"
                  value={fanGenerations === 'all' ? 'all' : String(fanGenerations)}
                  onChange={(event) => {
                    const value = event.target.value;
                    setFanGenerations(value === 'all' ? 'all' : Number(value));
                    setError(null);
                  }}
                  disabled={busy}
                >
                  <option value="all">All ancestors</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((count) => (
                    <option key={count} value={count}>
                      {count}
                    </option>
                  ))}
                </select>
                <Icon name="chevronDown" size={14} />
              </label>
            </div>
          </fieldset>
        )}

        <fieldset className="export-fieldset">
          <legend className="field-label">Format</legend>
          <div className="format-grid" role="radiogroup" aria-label="Export format">
            {FORMATS.map((option) => {
              const active = format === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-format={option.id}
                  className={`format-card ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    setFormat(option.id);
                    setError(null);
                  }}
                  disabled={busy}
                >
                  <span className="format-icon">
                    <Icon name={option.icon} size={22} />
                  </span>
                  <span className="format-info">
                    <strong>{option.title}</strong>
                    <small>{option.description}</small>
                    <span className="format-metric" data-testid={`metric-${option.id}`}>
                      {formatMetric(option.id)}
                    </span>
                  </span>
                  <span className={`radio-mark ${active ? 'is-active' : ''}`} aria-hidden="true">
                    {active && <span />}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {format !== 'svg' && (
          <fieldset className="export-fieldset">
            <legend className="field-label">
              {view === 'tree' ? (format === 'pdf' ? 'Poster image quality' : 'Resolution') : 'Image quality'}
            </legend>
            <div className="scale-row">
              <div className="segmented segmented--scale" role="radiogroup" aria-label="Export resolution">
                {SCALES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={scale === option.value}
                    className={`scale-pill ${scale === option.value ? 'is-active' : ''}`}
                    onClick={() => setScale(option.value)}
                    disabled={busy}
                  >
                    <strong>{option.label}</strong>
                    <small>{option.hint}</small>
                  </button>
                ))}
              </div>
              <div className="export-metric-box">
                <span className="export-metric-label">
                  {format === 'pdf' ? 'Poster size' : 'Final image'}
                </span>
                <strong data-testid="export-plan-metric">{formatMetric(format)}</strong>
              </div>
            </div>
            {plan.capped && (
              <div className="notice notice--warm" role="status">
                <Icon name="info" size={17} />
                <div>
                  <strong>Resolution adjusted to {plan.effectiveScale.toFixed(2)}×</strong>
                  <p>
                    {plan.pixelWidth.toLocaleString()} × {plan.pixelHeight.toLocaleString()} px is the largest this
                    browser can encode safely for a tree this size.
                    {limits.label === 'ios'
                      ? ' iPhone and iPad Safari use a smaller canvas limit — for maximum resolution, export from a desktop browser or choose SVG.'
                      : ' Choose SVG if you need unlimited detail.'}
                  </p>
                </div>
              </div>
            )}
          </fieldset>
        )}

        {view === 'tree' && (
        <div className="export-option-row">
          <div className="export-option-text">
            <strong>Poster framing</strong>
            <span>Include the family name, legend, export date and footer around the tree.</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={includeChrome}
            aria-label="Include title, legend and footer"
            className={`switch ${includeChrome ? 'is-on' : ''}`}
            onClick={() => setIncludeChrome((value) => !value)}
            disabled={busy}
          >
            <span className="switch-thumb" />
          </button>
        </div>
        )}

        <p className="export-note">
          {view === 'fan'
            ? format === 'pdf'
              ? 'PDF exports as one landscape fan-chart page at print quality. Print with “fit to page” for A4 or Letter.'
              : format === 'svg'
                ? 'SVG keeps every arc, label, photo and dashed placeholder as vectors. Fonts and photos are embedded.'
                : 'PNG files include the warm paper background, dotted texture, side legend and footer. Choose 2× or 3× for a crisp keepsake print.'
            : view === 'timeline'
              ? format === 'pdf'
                ? 'PDF exports as one tall timeline page at print quality. Print with “fit to page” for A4 or Letter.'
                : format === 'svg'
                  ? 'SVG keeps every bar, dot, year label and grid line as vectors. Fonts are embedded.'
                  : 'PNG files include the warm paper background, year grid, legend and footer. Tall timelines are capped to what the browser can encode — SVG has no limit.'
              : format === 'pdf'
                ? 'PDF exports as one large poster page (up to 200 inches) at print quality. Print with “fit to page” for A4 or Letter.'
                : format === 'svg'
                  ? 'SVG keeps every line, colour and letter as vectors. Fonts and photos are embedded, and some design tools may edit the text.'
                  : 'PNG files have a warm paper background and work anywhere. For very large trees, export at 2× or 3× for sharper zooming.'}
        </p>

        {busy && (
          <div className="export-progress" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" />
            <span>{progress || 'Rendering…'}</span>
          </div>
        )}

        {error && (
          <div className="notice notice--error" role="alert">
            <Icon name="alert" size={18} />
            <div>
              <strong>Export did not finish</strong>
              <p>{error}</p>
            </div>
          </div>
        )}
      </div>

      <div className="modal-actions export-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary btn-export"
          onClick={() => void handleExport()}
          disabled={busy || !canExport}
          data-testid="export-submit"
        >
          {busy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="download" size={18} />}
          {busy ? 'Exporting…' : exportLabel}
        </button>
      </div>
    </Modal>
  );
}