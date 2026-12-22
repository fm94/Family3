import { useMemo, useState } from 'react';
import type { FamilyProject } from '../shared/types';
import type { FamilyLayout } from '../shared/layout';
import type { ExportFormat } from '../shared/exportPlan';
import { computeExportPlan } from '../shared/exportPlan';
import { Modal } from './Modal';
import { Icon, type IconName } from './Icon';
import {
  detectRasterLimits,
  downloadBlob,
  exportFamilyTree,
  type ExportResult,
} from '../lib/exportClient';

interface ExportModalProps {
  project: FamilyProject;
  layout: FamilyLayout;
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

export function ExportModal({ project, layout, onClose, onExported }: ExportModalProps) {
  const [format, setFormat] = useState<ExportFormat>('png');
  const [scale, setScale] = useState(2);
  const [includeChrome, setIncludeChrome] = useState(true);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);

  const limits = useMemo(() => detectRasterLimits(), []);
  const plans = useMemo(
    () => ({
      png: computeExportPlan(layout, { format: 'png', scale, includeChrome }, limits),
      pdf: computeExportPlan(layout, { format: 'pdf', scale, includeChrome }, limits),
      svg: computeExportPlan(layout, { format: 'svg', scale: 1, includeChrome }, limits),
    }),
    [layout, scale, includeChrome, limits],
  );
  const plan = plans[format];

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

  const exportLabel = format === 'png' ? 'Export PNG' : format === 'pdf' ? 'Export PDF' : 'Export SVG';

  return (
    <Modal
      title="Export your family tree"
      eyebrow="KEEP A COPY"
      subtitle="Choose a format and quality. Everything is rendered right here in your browser — nothing leaves your server."
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      className="export-modal"
    >
      <div className="export-body">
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
              {format === 'pdf' ? 'Poster image quality' : 'Resolution'}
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

        <p className="export-note">
          {format === 'pdf'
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
          disabled={busy || layout.empty}
          data-testid="export-submit"
        >
          {busy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="download" size={18} />}
          {busy ? 'Exporting…' : exportLabel}
        </button>
      </div>
    </Modal>
  );
}
