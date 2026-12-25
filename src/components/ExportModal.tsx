import { useMemo, useState } from 'react';
import type { FamilyProject, Person } from '../shared/types';
import type { FamilyLayout } from '../shared/layout';
import type { ExportFormat } from '../shared/exportPlan';
import { computeExportPlan, computeTiledPdfPlan } from '../shared/exportPlan';
import { Modal } from './Modal';
import { Icon, type IconName } from './Icon';
import {
  detectRasterLimits,
  downloadBlob,
  exportFamilyTree,
  exportFanChart,
  exportFullFanChart,
  exportTimeline,
  type ExportResult,
} from '../lib/exportClient';
import {
  FAN_CHART_HEIGHT,
  FAN_CHART_WIDTH,
  FULL_FAN_CHART_HEIGHT,
  FULL_FAN_CHART_WIDTH,
  buildAncestorFan,
  type FanGenerationsOption,
} from '../shared/fanChart';
import { TIMELINE_WIDTH, buildTimeline, timelineHeight, timelineSummaryParts } from '../shared/timeline';
import { displayName, initialsOf } from '../shared/model';
import { cardLifespan } from '../shared/dates';
import { useI18n } from '../lib/locale';
import type { MessageKey } from '../shared/i18n';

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
  titleKey: MessageKey;
  descriptionKey: MessageKey;
  icon: IconName;
}

const FORMATS: FormatOption[] = [
  { id: 'png', titleKey: 'export.formatPngTitle', descriptionKey: 'export.formatPngDesc', icon: 'image' },
  { id: 'pdf', titleKey: 'export.formatPdfTitle', descriptionKey: 'export.formatPdfDesc', icon: 'fileText' },
  { id: 'svg', titleKey: 'export.formatSvgTitle', descriptionKey: 'export.formatSvgDesc', icon: 'code' },
];

const SCALES: Array<{ value: number; label: string; hintKey: MessageKey }> = [
  { value: 1, label: '1×', hintKey: 'export.scaleStandard' },
  { value: 2, label: '2×', hintKey: 'export.scaleHigh' },
  { value: 3, label: '3×', hintKey: 'export.scaleMaximum' },
];

export function ExportModal({ project, layout, initialFanPersonId, onClose, onExported }: ExportModalProps) {
  const { t, tp } = useI18n();
  const [view, setView] = useState<'tree' | 'fan' | 'fullfan' | 'timeline'>('tree');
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
      pdf: computeTiledPdfPlan(layout, { format: 'pdf', scale, includeChrome: false }, limits),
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
  const fullFanPlans = useMemo(() => {
    const fullFanLayout = { width: FULL_FAN_CHART_WIDTH, height: FULL_FAN_CHART_HEIGHT };
    return {
      png: computeExportPlan(fullFanLayout, { format: 'png', scale, includeChrome: false }, limits),
      pdf: computeExportPlan(fullFanLayout, { format: 'pdf', scale, includeChrome: false }, limits),
      svg: computeExportPlan(fullFanLayout, { format: 'svg', scale: 1, includeChrome: false }, limits),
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
  const plans =
    view === 'fan'
      ? fanPlans
      : view === 'fullfan'
        ? fullFanPlans
        : view === 'timeline'
          ? timelinePlans
          : treePlans;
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
    view === 'fan' || view === 'fullfan'
      ? fanData !== null
      : view === 'timeline'
        ? timelineData.entries.length > 0
        : !layout.empty;

  const choosePerson = (person: Person): void => {
    setFocusPersonId(person.id);
    setPersonQuery(displayName(person));
    setPickerOpen(false);
    setError(null);
  };


  const formatMetric = (id: ExportFormat): string => {
    const candidate = plans[id];
    if (id === 'svg') {
      return t('export.metricUnits', {
        width: candidate.svgWidth.toLocaleString(),
        height: candidate.svgHeight.toLocaleString(),
      });
    }
    if (id === 'pdf') {
      const dpi = Math.round(candidate.pdfDpi);
      if (view === 'tree') {
        const pages = candidate.pdfPageCount || 1;
        return pages === 1
          ? t('export.metricPdfA4One', { dpi })
          : t('export.metricPdfA4Many', { pages, dpi });
      }
      const wIn = (candidate.pdfPageWidthPt / 72).toFixed(1);
      const hIn = (candidate.pdfPageHeightPt / 72).toFixed(1);
      return t('export.metricPdf', { width: wIn, height: hIn, dpi });
    }
    return t('export.metricPng', {
      width: candidate.pixelWidth.toLocaleString(),
      height: candidate.pixelHeight.toLocaleString(),
    });
  };

  const handleExport = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setProgress(t('export.preparing'));
    try {
      if (view === 'fan' || view === 'fullfan') {
        if (!fanData) throw new Error(t('export.needPerson'));
        const result =
          view === 'fullfan'
            ? await exportFullFanChart(
                fanData,
                { format, scale, includeChrome: false },
                { onProgress: setProgress },
              )
            : await exportFanChart(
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
      setError(err instanceof Error ? err.message : t('export.failed'));
      setBusy(false);
    }
  };

  const formatName = format === 'png' ? 'PNG' : format === 'pdf' ? 'PDF' : 'SVG';
  const exportLabel =
    view === 'fan'
      ? t('export.buttonFan', { format: formatName })
      : view === 'fullfan'
        ? t('export.buttonFullFan', { format: formatName })
        : view === 'timeline'
          ? t('export.buttonTimeline', { format: formatName })
          : t('export.buttonTree', { format: formatName });

  return (
    <Modal
      title={
        view === 'fan'
          ? t('export.titleFan')
          : view === 'fullfan'
            ? t('export.titleFullFan')
            : view === 'timeline'
              ? t('export.titleTimeline')
              : t('export.titleTree')
      }
      eyebrow={
        view === 'fan'
          ? t('export.eyebrowFan')
          : view === 'fullfan'
            ? t('export.eyebrowFullFan')
            : view === 'timeline'
              ? t('export.eyebrowTimeline')
              : t('export.eyebrowTree')
      }
      subtitle={
        view === 'fan'
          ? t('export.subtitleFan')
          : view === 'fullfan'
            ? t('export.subtitleFullFan')
            : view === 'timeline'
              ? t('export.subtitleTimeline')
              : t('export.subtitleTree')
      }
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      className="export-modal"
    >
      <div className="export-body">
        <div className="export-view-tabs" role="tablist" aria-label={t('export.tabsAria')}>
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
            {t('export.tabTree')}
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
            {t('export.tabFan')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'fullfan'}
            className={`export-view-tab ${view === 'fullfan' ? 'is-active' : ''}`}
            data-testid="export-view-fullfan"
            onClick={() => {
              setView('fullfan');
              setError(null);
            }}
            disabled={busy}
          >
            <Icon name="refresh" size={16} />
            {t('export.tabFullFan')}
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
            {t('export.tabTimeline')}
          </button>
        </div>

        {view === 'timeline' && (
          <fieldset className="export-fieldset">
            <legend className="field-label">{t('export.timelineLegend')}</legend>
            <div className="fan-summary" data-testid="timeline-summary">
              {timelineData.entries.length === 0
                ? t('export.timelineEmpty')
                : tp('export.timelineSummary', timelineData.datedPeople, {
                    total: timelineData.totalPeople,
                    min: timelineData.minYear,
                    max: timelineData.maxYear,
                    parts: timelineSummaryParts(timelineData),
                  })}
            </div>
            {timelineData.entries.length === 0 && (
              <p className="export-note export-note--tight">
                {t('export.timelineEmptyNote')}
              </p>
            )}
          </fieldset>
        )}

        {(view === 'fan' || view === 'fullfan') && (
          <fieldset className="export-fieldset fan-export-fieldset">
            <legend className="field-label">{t('export.fanPersonCentre')}</legend>
            <div className="fan-picker">
              <div className="fan-picker-field">
                <Icon name="search" size={17} />
                <input
                  type="text"
                  role="combobox"
                  aria-expanded={pickerOpen}
                  aria-controls="fan-person-list"
                  aria-autocomplete="list"
                  aria-label={t('export.fanPersonCentre')}
                  data-testid="fan-person-input"
                  placeholder={t('export.fanSearchPlaceholder')}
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
                    <div className="fan-picker-empty">{t('export.fanNoMatch', { query: personQuery.trim() })}</div>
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
                      ? t('export.fanNoParents')
                      : fanData.truncated
                        ? t('export.fanSummaryCapped', {
                            generations: tp('fan.generation', fanData.generations),
                            ancestors: tp('fan.ancestor', fanData.totalAncestors),
                          })
                        : t('export.fanSummary', {
                            generations: tp('fan.generation', fanData.generations),
                            ancestors: tp('fan.ancestor', fanData.totalAncestors),
                          })
                    : t('export.fanPickPerson')
                  : t('export.fanPickPerson')}
              </div>
              <label className="fan-depth-control">
                <span>{t('export.fanGenerations')}</span>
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
                  <option value="all">{t('export.fanAllAncestors')}</option>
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
          <legend className="field-label">{t('export.formatLegend')}</legend>
          <div className="format-grid" role="radiogroup" aria-label={t('export.formatAria')}>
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
                    <strong>
                      {t(
                        view === 'tree' && option.id === 'pdf'
                          ? 'export.formatPdfTreeTitle'
                          : option.titleKey,
                      )}
                    </strong>
                    <small>
                      {t(
                        view === 'tree' && option.id === 'pdf'
                          ? 'export.formatPdfTreeDesc'
                          : option.descriptionKey,
                      )}
                    </small>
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
              {view === 'tree'
                ? format === 'pdf'
                  ? t('export.printQuality')
                  : t('export.resolution')
                : t('export.imageQuality')}
            </legend>
            <div className="scale-row">
              <div className="segmented segmented--scale" role="radiogroup" aria-label={t('export.resolutionAria')}>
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
                    <small>{t(option.hintKey)}</small>
                  </button>
                ))}
              </div>
              <div className="export-metric-box">
                <span className="export-metric-label">
                  {view === 'tree' && format === 'pdf'
                    ? t('export.printPages')
                    : format === 'pdf'
                      ? t('export.posterSize')
                      : t('export.finalImage')}
                </span>
                <strong data-testid="export-plan-metric">{formatMetric(format)}</strong>
              </div>
            </div>
            {plan.capped && (
              <div className="notice notice--warm" role="status">
                <Icon name="info" size={17} />
                <div>
                  <strong>{t('export.cappedTitle', { scale: plan.effectiveScale.toFixed(2) })}</strong>
                  <p>
                    {t('export.cappedBody', {
                      width: plan.pixelWidth.toLocaleString(),
                      height: plan.pixelHeight.toLocaleString(),
                    })}{' '}
                    {limits.label === 'ios' ? t('export.cappedIos') : t('export.cappedSvg')}
                  </p>
                </div>
              </div>
            )}
          </fieldset>
        )}

        {view === 'tree' && format !== 'pdf' && (
        <div className="export-option-row">
          <div className="export-option-text">
            <strong>{t('export.framing')}</strong>
            <span>{t('export.framingHint')}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={includeChrome}
            aria-label={t('export.framingAria')}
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
              ? t('export.fanNotePdf')
              : format === 'svg'
                ? t('export.fanNoteSvg')
                : t('export.fanNotePng')
            : view === 'fullfan'
              ? format === 'pdf'
                ? t('export.fullFanNotePdf')
                : format === 'svg'
                  ? t('export.fullFanNoteSvg')
                  : t('export.fullFanNotePng')
              : view === 'timeline'
                ? format === 'pdf'
                  ? t('export.timelineNotePdf')
                  : format === 'svg'
                    ? t('export.timelineNoteSvg')
                    : t('export.timelineNotePng')
                : format === 'pdf'
                  ? t('export.treeNotePdf')
                  : format === 'svg'
                    ? t('export.treeNoteSvg')
                    : t('export.treeNotePng')}
        </p>

        {busy && (
          <div className="export-progress" role="status" aria-live="polite">
            <span className="spinner" aria-hidden="true" />
            <span>{progress || t('export.rendering')}</span>
          </div>
        )}

        {error && (
          <div className="notice notice--error" role="alert">
            <Icon name="alert" size={18} />
            <div>
              <strong>{t('export.errorTitle')}</strong>
              <p>{error}</p>
            </div>
          </div>
        )}
      </div>

      <div className="modal-actions export-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </button>
        <button
          type="button"
          className="btn btn-primary btn-export"
          onClick={() => void handleExport()}
          disabled={busy || !canExport}
          data-testid="export-submit"
        >
          {busy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="download" size={18} />}
          {busy ? t('export.exporting') : exportLabel}
        </button>
      </div>
    </Modal>
  );
}