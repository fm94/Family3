import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { FamilyProject, Gender, PersonInput, RelationKind } from '../shared/types';
import { GENDER_LABELS, GENDERS } from '../shared/types';
import { displayName, shortName } from '../shared/model';
import { lifespanText } from '../shared/dates';
import { getPartnerLinks, linkCandidates, parentUnionOf, type LinkKind } from '../shared/ops';
import { Modal } from './Modal';
import { Avatar } from './Avatar';
import { Icon } from './Icon';

export type AddKind = 'standalone' | RelationKind;

export type AddPayload =
  | { mode: 'new'; kind: AddKind; input: PersonInput; otherParentId: string | null }
  | { mode: 'link'; kind: LinkKind; existingId: string; otherParentId: string | null };

interface AddRelationModalProps {
  project: FamilyProject;
  kind: AddKind;
  anchorId?: string;
  onClose: () => void;
  /** Return an error message to keep the dialog open, or null on success. */
  onSubmit: (payload: AddPayload) => string | null;
}

const GENDER_SYMBOL: Record<Gender, string> = {
  female: '♀',
  male: '♂',
  nonbinary: 'N',
  unknown: '?',
};

const COPY: Record<AddKind, { eyebrow: string; cta: string; linkCta: string; newTitle: string }> = {
  standalone: { eyebrow: 'A NEW CHAPTER', cta: 'Add person', linkCta: 'Link person', newTitle: 'Add a person' },
  partner: { eyebrow: 'GROW THE FAMILY', cta: 'Add partner', linkCta: 'Link as partner', newTitle: 'Add a partner' },
  child: { eyebrow: 'GROW THE FAMILY', cta: 'Add child', linkCta: 'Link as child', newTitle: 'Add a child' },
  parent: { eyebrow: 'GROW THE FAMILY', cta: 'Add parent', linkCta: 'Link as parent', newTitle: 'Add a parent' },
};

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function AddRelationModal({ project, kind, anchorId, onClose, onSubmit }: AddRelationModalProps) {
  const anchor = anchorId ? project.people.find((p) => p.id === anchorId) : undefined;
  const isStandalone = kind === 'standalone';
  const supportsLink = !isStandalone;

  const partnerOptions = useMemo(() => {
    if (!anchor || kind !== 'child') return [];
    const seen = new Set<string>();
    const options: Array<{ id: string; name: string }> = [];
    for (const link of getPartnerLinks(project, anchor.id)) {
      if (link.partner && !seen.has(link.partner.id)) {
        seen.add(link.partner.id);
        options.push({ id: link.partner.id, name: displayName(link.partner) });
      }
    }
    return options;
  }, [project, anchor, kind]);

  const [mode, setMode] = useState<'new' | 'link'>('new');
  const [givenName, setGivenName] = useState('');
  const [familyName, setFamilyName] = useState(() => {
    if (!anchor || kind === 'partner' || isStandalone) return '';
    if (kind === 'child' && !anchor.familyName) {
      const firstPartner = getPartnerLinks(project, anchor.id).find((l) => l.partner)?.partner;
      return firstPartner?.familyName ?? '';
    }
    return anchor.familyName ?? '';
  });
  const [familyTouched, setFamilyTouched] = useState(false);
  const [gender, setGender] = useState<Gender>('unknown');
  const [deceased, setDeceased] = useState(false);
  const [birthDate, setBirthDate] = useState('');
  const [deathDate, setDeathDate] = useState('');
  const [otherParentId, setOtherParentId] = useState(() => (kind === 'child' ? partnerOptions[0]?.id ?? '' : ''));
  const [linkSelectedId, setLinkSelectedId] = useState<string | null>(null);
  const [linkQuery, setLinkQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const givenRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const firstRenderRef = useRef(true);

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    setError(null);
    const timer = window.setTimeout(() => {
      if (mode === 'new') givenRef.current?.focus();
      else searchRef.current?.focus();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [mode]);

  const existingParentUnion = anchor && kind === 'parent' ? parentUnionOf(project, anchor.id) : undefined;
  const existingParents = (existingParentUnion?.partners ?? [])
    .map((id) => project.people.find((p) => p.id === id))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  const candidates = useMemo(() => {
    if (!anchor || !supportsLink || mode !== 'link') return [];
    return linkCandidates(project, anchor.id, kind, kind === 'child' ? otherParentId || null : null);
  }, [project, anchor, kind, mode, otherParentId, supportsLink]);

  const filteredCandidates = useMemo(() => {
    const q = normalizeText(linkQuery);
    if (!q) return candidates;
    return candidates.filter((p) => normalizeText(`${p.givenName} ${p.familyName}`).includes(q));
  }, [candidates, linkQuery]);

  const selectedLinkPerson = linkSelectedId ? project.people.find((p) => p.id === linkSelectedId) ?? null : null;

  const handleOtherParentChange = (value: string) => {
    setOtherParentId(value);
    setError(null);
    if (kind === 'child' && !familyTouched && anchor) {
      const partner = project.people.find((p) => p.id === value);
      const suggested = anchor.familyName || partner?.familyName || '';
      setFamilyName(suggested);
    }
    if (kind === 'child' && linkSelectedId && !linkCandidates(project, anchorId as string, 'child', value || null).some((p) => p.id === linkSelectedId)) {
      setLinkSelectedId(null);
    }
  };

  const submitNew = (event: FormEvent) => {
    event.preventDefault();
    if (!givenName.trim() && !familyName.trim()) {
      setError('Please enter at least a given name or a family name.');
      givenRef.current?.focus();
      return;
    }
    const input: PersonInput = {
      givenName: givenName.trim(),
      familyName: familyName.trim(),
      gender,
      deceased,
      birthDate: birthDate.trim(),
      deathDate: deceased ? deathDate.trim() : '',
    };
    const result = onSubmit({
      mode: 'new',
      kind,
      input,
      otherParentId: kind === 'child' ? otherParentId || null : null,
    });
    if (result) setError(result);
  };

  const submitLink = (event: FormEvent) => {
    event.preventDefault();
    if (!linkSelectedId) {
      setError('Choose an existing person to link.');
      return;
    }
    const result = onSubmit({
      mode: 'link',
      kind: kind as LinkKind,
      existingId: linkSelectedId,
      otherParentId: kind === 'child' ? otherParentId || null : null,
    });
    if (result) setError(result);
  };

  const copy = COPY[kind];
  const title =
    isStandalone || !anchor
      ? copy.newTitle
      : kind === 'partner'
        ? `Add a partner to ${shortName(anchor)}`
        : kind === 'child'
          ? `Add a child to ${shortName(anchor)}`
          : `Add a parent to ${shortName(anchor)}`;

  let subtitle: string;
  if (isStandalone || !anchor) {
    subtitle = 'Start with someone you know — a parent, a grandparent, or yourself. You can add more people in a moment.';
  } else if (kind === 'partner') {
    subtitle = `A partner sits beside ${shortName(anchor)}. You can add children to the couple afterwards.`;
  } else if (kind === 'child') {
    subtitle = partnerOptions.length > 0
      ? `The child appears below ${shortName(anchor)} and their partner. Choose the other parent below.`
      : `The child appears below ${shortName(anchor)}. You can add a partner to ${shortName(anchor)} later.`;
  } else if (existingParents.length === 1) {
    subtitle = `${shortName(anchor)} already has one parent, ${shortName(existingParents[0])}. This adds a second parent beside them.`;
  } else {
    subtitle = `The new parent appears above ${shortName(anchor)}.`;
  }

  const activeCta = mode === 'link' ? copy.linkCta : copy.cta;

  return (
    <Modal
      title={title}
      eyebrow={copy.eyebrow}
      subtitle={subtitle}
      onClose={onClose}
      size="md"
      className="add-modal"
    >
      {supportsLink && (
        <div className="mode-tabs" role="tablist" aria-label="How would you like to add this person?">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'new'}
            className={`mode-tab ${mode === 'new' ? 'is-active' : ''}`}
            onClick={() => setMode('new')}
          >
            <Icon name="userPlus" size={17} /> New person
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'link'}
            className={`mode-tab ${mode === 'link' ? 'is-active' : ''}`}
            onClick={() => setMode('link')}
          >
            <Icon name="focus" size={17} /> Link existing person
          </button>
        </div>
      )}

      {mode === 'new' || !supportsLink ? (
        <form className="relation-form" onSubmit={submitNew} noValidate>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Given names</span>
              <input
                ref={givenRef}
                className="input"
                value={givenName}
                onChange={(event) => {
                  setGivenName(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Elena Maria"
                maxLength={120}
                autoComplete="off"
                data-autofocus="true"
              />
            </label>
            <label className="field">
              <span className="field-label">Family name</span>
              <input
                className="input"
                value={familyName}
                onChange={(event) => {
                  setFamilyName(event.target.value);
                  setFamilyTouched(true);
                  if (error) setError(null);
                }}
                placeholder="e.g. Rossi"
                maxLength={120}
                autoComplete="off"
              />
            </label>
          </div>

          {kind === 'child' && anchor && (
            <label className="field field--full">
              <span className="field-label">Other parent</span>
              {partnerOptions.length > 0 ? (
                <select
                  className="input select"
                  value={otherParentId}
                  onChange={(event) => handleOtherParentChange(event.target.value)}
                >
                  {partnerOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      With {option.name}
                    </option>
                  ))}
                  <option value="">No second parent — single parent</option>
                </select>
              ) : (
                <div className="field-static">
                  <Icon name="info" size={15} /> {shortName(anchor)} has no partner in the tree yet, so this will be a single-parent family.
                </div>
              )}
            </label>
          )}

          <fieldset className="field field--full fieldset">
            <legend className="field-label">Gender</legend>
            <div className="segmented segmented--gender" role="group" aria-label="Gender">
              {GENDERS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`gender-pill gender-pill--${option} ${gender === option ? 'is-active' : ''}`}
                  aria-pressed={gender === option}
                  onClick={() => setGender(option)}
                >
                  <span className="gender-symbol">{GENDER_SYMBOL[option]}</span>
                  {GENDER_LABELS[option]}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="field field--full fieldset">
            <legend className="field-label">Life status</legend>
            <div className="status-toggle" role="group" aria-label="Life status">
              <button
                type="button"
                className={`status-option status-option--living ${!deceased ? 'is-active' : ''}`}
                aria-pressed={!deceased}
                onClick={() => {
                  setDeceased(false);
                  setDeathDate('');
                }}
              >
                <span className="status-dot status-dot--living" />
                <span>
                  <strong>Living</strong>
                  <small>Shown in green</small>
                </span>
              </button>
              <button
                type="button"
                className={`status-option status-option--deceased ${deceased ? 'is-active' : ''}`}
                aria-pressed={deceased}
                onClick={() => setDeceased(true)}
              >
                <span className="status-dot status-dot--deceased" />
                <span>
                  <strong>Deceased</strong>
                  <small>Shown in rose</small>
                </span>
              </button>
            </div>
          </fieldset>

          <div className="form-grid">
            <label className={`field ${!deceased ? 'field--full' : ''}`}>
              <span className="field-label">
                Birth date <em>optional</em>
              </span>
              <input
                className="input"
                value={birthDate}
                onChange={(event) => setBirthDate(event.target.value)}
                placeholder="1952 or 1952-04-12"
                maxLength={60}
                autoComplete="off"
              />
            </label>
            {deceased && (
              <label className="field">
                <span className="field-label">
                  Death date <em>optional</em>
                </span>
                <input
                  className="input"
                  value={deathDate}
                  onChange={(event) => setDeathDate(event.target.value)}
                  placeholder="2021 or 2021-03-08"
                  maxLength={60}
                  autoComplete="off"
                />
              </label>
            )}
          </div>
          <p className="field-hint">Dates are flexible — a year is enough, or use YYYY-MM-DD for exact dates.</p>

          {error && (
            <p className="form-error" role="alert">
              <Icon name="alert" size={15} /> {error}
            </p>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              <Icon name="plus" size={18} /> {copy.cta}
            </button>
          </div>
        </form>
      ) : (
        <form className="relation-form" onSubmit={submitLink} noValidate>
          {anchor && kind === 'child' && partnerOptions.length > 0 && (
            <label className="field field--full">
              <span className="field-label">Other parent</span>
              <select
                className="input select"
                value={otherParentId}
                onChange={(event) => handleOtherParentChange(event.target.value)}
              >
                {partnerOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    With {option.name}
                  </option>
                ))}
                <option value="">No second parent — single parent</option>
              </select>
            </label>
          )}

          <div className="field field--full">
            <label className="field-label" htmlFor="link-search">
              Find someone already in this tree
            </label>
            <div className="search-input search-input--modal">
              <Icon name="search" size={17} />
              <input
                id="link-search"
                ref={searchRef}
                className="input"
                value={linkQuery}
                onChange={(event) => {
                  setLinkQuery(event.target.value);
                  if (error) setError(null);
                }}
                placeholder="Search by name…"
                autoComplete="off"
                data-autofocus="true"
              />
            </div>
          </div>

          <div className="picker-list" role="listbox" aria-label="People available to link">
            {candidates.length === 0 ? (
              <div className="picker-empty">
                <Icon name="info" size={18} />
                <span>
                  {kind === 'partner'
                    ? 'No one in this tree can be linked as a partner of this person. Add a new person instead.'
                    : kind === 'child'
                      ? 'No eligible people right now — someone linked as a child must not already have parents, and cannot be a partner or ancestor of the parents.'
                      : 'No eligible people right now. Add a new person instead.'}
                </span>
              </div>
            ) : filteredCandidates.length === 0 ? (
              <div className="picker-empty">
                <Icon name="search" size={18} />
                <span>No one matches “{linkQuery.trim()}”.</span>
              </div>
            ) : (
              filteredCandidates.map((person) => {
                const selected = linkSelectedId === person.id;
                return (
                  <button
                    key={person.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={`picker-row ${selected ? 'is-selected' : ''}`}
                    onClick={() => {
                      setLinkSelectedId(selected ? null : person.id);
                      setError(null);
                    }}
                  >
                    <Avatar person={person} size={38} />
                    <span className="picker-row-text">
                      <strong>{displayName(person)}</strong>
                      <small>{lifespanText(person)}</small>
                    </span>
                    <span className={`picker-check ${selected ? 'is-selected' : ''}`}>
                      {selected && <Icon name="check" size={14} strokeWidth={2.4} />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {selectedLinkPerson && (
            <p className="link-note">
              <Icon name="info" size={15} /> You are linking <strong>{displayName(selectedLinkPerson)}</strong> as{' '}
              {kind === 'partner' ? 'a partner' : kind === 'child' ? 'a child' : 'a parent'} without creating a new person.
            </p>
          )}

          {error && (
            <p className="form-error" role="alert">
              <Icon name="alert" size={15} /> {error}
            </p>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={!linkSelectedId}>
              <Icon name="check" size={18} /> {activeCta}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
