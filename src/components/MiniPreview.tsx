import { memo, useMemo } from 'react';
import type { Person, ProjectPreview } from '../shared/types';
import { buildLayout, CARD_H, CARD_W, type FamilyLayout } from '../shared/layout';
import { initialsOf } from '../shared/model';
import { escapeXml, truncateToWidth } from '../shared/render';

interface MiniPreviewProps {
  preview: ProjectPreview;
  className?: string;
}

/** Lightweight thumbnail of a tree for project cards — real layout, simplified drawing. */
function renderMiniTree(preview: ProjectPreview, layout: FamilyLayout): string {
  const byId = new Map(preview.people.map((person) => [person.id, person]));
  const connectors = layout.unions
    .map((union) => {
      const parts: string[] = [];
      for (const point of union.partnerPoints) parts.push(`M ${point.x.toFixed(1)} ${point.y.toFixed(1)} V ${union.busY.toFixed(1)}`);
      if (union.maxX - union.minX > 0.5) parts.push(`M ${union.minX.toFixed(1)} ${union.busY.toFixed(1)} H ${union.maxX.toFixed(1)}`);
      for (const point of union.childPoints) parts.push(`M ${point.x.toFixed(1)} ${union.busY.toFixed(1)} V ${point.y.toFixed(1)}`);
      return parts.length ? `<path d="${parts.join(' ')}"/>` : '';
    })
    .join('');

  const cards = [...layout.people.values()]
    .map((lp) => {
      const person = byId.get(lp.id);
      if (!person) return '';
      const deceased = person.deceased;
      const rail = deceased ? '#B4524F' : '#2E8B68';
      const soft = deceased ? '#FBEEEB' : '#EAF6F0';
      const ink = deceased ? '#8E3C3A' : '#1E6B4F';
      const stroke = deceased ? '#EBD3CE' : '#CFE6D9';
      const given = person.givenName.trim();
      const family = person.familyName.trim();
      const primary = escapeXml(truncateToWidth(given || family || 'Unnamed', 132, 18, -0.15, 'serif'));
      const secondary = escapeXml(truncateToWidth(given && family ? family.toUpperCase() : '', 132, 9.5, 1.2, 'sans'));
      return `<g transform="translate(${lp.x.toFixed(1)} ${lp.y.toFixed(1)})">
        <rect width="${CARD_W}" height="${CARD_H}" rx="18" fill="#FFFDF9" fill-opacity="0.96" stroke="${stroke}" stroke-width="1.4"/>
        <rect x="2" y="22" width="4" height="52" rx="2" fill="${rail}"/>
        <circle cx="47" cy="48" r="24.5" fill="${soft}"/>
        <text x="47" y="54.5" text-anchor="middle" font-family="'Fraunces Variable', Georgia, serif" font-weight="600" font-size="18" fill="${ink}">${escapeXml(initialsOf({ givenName: person.givenName, familyName: person.familyName }))}</text>
        <text x="85" y="37" font-family="'Fraunces Variable', Georgia, serif" font-weight="600" font-size="18" fill="#1E2B27">${primary}</text>
        <text x="85" y="54.5" font-family="'Manrope Variable', Arial, sans-serif" font-weight="700" font-size="9.2" letter-spacing="1.2" fill="#7A7F77">${secondary}</text>
        <circle cx="88.5" cy="75" r="3.1" fill="${rail}"/>
        <rect x="97" y="72" width="${deceased ? 64 : 58}" height="6" rx="3" fill="${deceased ? '#E9CFCA' : '#CFE6D9'}"/>
      </g>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><g fill="none" stroke="#BCAF9C" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${connectors}</g>${cards}</svg>`;
}

export const MiniPreview = memo(function MiniPreview({ preview, className }: MiniPreviewProps) {
  const layout = useMemo(
    () =>
      buildLayout({
        people: preview.people as unknown as Person[],
        unions: preview.unions,
      }),
    [preview],
  );
  const svg = useMemo(() => (layout.empty ? '' : renderMiniTree(preview, layout)), [preview, layout]);

  if (layout.empty || !svg) {
    return (
      <div className={`mini-preview mini-preview--empty ${className ?? ''}`} aria-hidden="true">
        <div className="preview-empty-art">
          <svg width="120" height="86" viewBox="0 0 120 86" aria-hidden="true">
            <ellipse cx="60" cy="46" rx="52" ry="34" fill="#EFE6D8" opacity="0.7" />
            <path d="M60 30V46M36 46H84M36 46V58M84 46V58" fill="none" stroke="#BCAE9A" strokeWidth="2" strokeLinecap="round" />
            <rect x="34" y="8" width="52" height="24" rx="8" fill="#FFFDF9" stroke="#D6E7DC" />
            <circle cx="47" cy="20" r="6.5" fill="#EAF6F0" />
            <rect x="58" y="15" width="20" height="4" rx="2" fill="#D9D2C7" />
            <rect x="58" y="22" width="13" height="3.5" rx="1.75" fill="#E9E3D9" />
            <rect x="11" y="56" width="50" height="24" rx="8" fill="#FFFDF9" stroke="#D9D0C3" strokeDasharray="4 4" />
            <rect x="59" y="56" width="50" height="24" rx="8" fill="#FFFDF9" stroke="#D9D0C3" strokeDasharray="4 4" />
            <path d="M36 68h8M32 68h0M84 68h8M80 68h0" stroke="#C9BBA7" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </div>
        <span>An empty tree, waiting for its first name</span>
      </div>
    );
  }

  return (
    <div
      className={`mini-preview ${className ?? ''}`}
      // Deterministic, fully escaped SVG generated from the project's own preview data.
      dangerouslySetInnerHTML={{ __html: svg }}
      aria-label={`Preview of ${preview.people.length} family members`}
    />
  );
});

/** Convert a real project (e.g. the built-in demo) into the lightweight preview shape. */
export function previewFromProject(project: { people: Person[]; unions: ProjectPreview['unions'] }): ProjectPreview {
  return {
    people: project.people.map((person) => ({
      id: person.id,
      givenName: person.givenName,
      familyName: person.familyName,
      gender: person.gender,
      deceased: person.deceased,
    })),
    unions: project.unions,
  };
}
