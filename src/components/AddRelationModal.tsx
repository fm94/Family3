import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { FamilyProject, Gender, PersonInput, RelationKind } from '../shared/types';
import { GENDERS } from '../shared/types';
import { displayName, shortName } from '../shared/model';
import { lifespanText } from '../shared/dates';
import { getPartnerLinks, linkCandidates, parentUnionOf, type LinkKind } from '../shared/ops';
import { Modal } from './Modal';
import { Avatar } from './Avatar';
import { Icon } from './Icon';
import { useI18n } from '../lib/locale';
import type { MessageKey } from '../shared/i18n';

export type AddKind = 'standalone' | RelationKind;

export type AddPayload =
  | { mode: 'new'; kind: AddKind; inputs: PersonInput[]; otherParentId: string | null }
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
};

const COPY: Record<AddKind, { eyebrow: MessageKey; cta: MessageKey; linkCta: MessageKey; newTitle: MessageKey }> = {
  standalone: {
    eyebrow: 'relations.eyebrowNewChapter',
    cta: 'relations.ctaAddPerson',
    linkCta: 'relations.linkCtaLinkPerson',
    newTitle: 'relations.titleAddPerson',
  },
  partner: {
    eyebrow: 'relations.eyebrowGrowFamily',
    cta: 'relations.ctaAddPartner',
    linkCta: 'relations.linkCtaLinkAsPartner',
    newTitle: 'relations.titleAddPartner',
  },
  child: {
    eyebrow: 'relations.eyebrowGrowFamily',
    cta: 'relations.ctaAddChild',
    linkCta: 'relations.linkCtaLinkAsChild',
    newTitle: 'relations.titleAddChildren',
  },
  parent: {
    eyebrow: 'relations.eyebrowGrowFamily',
    cta: 'relations.ctaAddParent',
    linkCta: 'relations.linkCtaLinkAsParent',
    newTitle: 'relations.titleAddParent',
  },
};

interface ChildDraft {
  key: number;
  givenName: string;
  gender: Gender;
}

const MAX_CHILD_ROWS = 20;

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function AddRelationModal({ project, kind, anchorId, onClose, onSubmit }: AddRelationModalProps) {
  const { t, tp } = useI18n();
  const anchor = anchorId ? project.people.find((p) => p.id === anchorId) : undefined;
  const isStandalone = kind === 'standalone';
  const supportsLink = !isStandalone;
  const genderLabel = (option: Gender) => t(option === 'female' ? 'common.genderFemale' : 'common.genderMale');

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
  const [gender, setGender] = useState<Gender>('female');
  const [deceased, setDeceased] = useState(false);
  const [birthDate, setBirthDate] = useState('');
  const [deathDate, setDeathDate] = useState('');
  const [otherParentId, setOtherParentId] = useState(() => (kind === 'child' ? partnerOptions[0]?.id ?? '' : ''));
  const [linkSelectedId, setLinkSelectedId] = useState<string | null>(null);
  const [linkQuery, setLinkQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [childRows, setChildRows] = useState<ChildDraft[]>([{ key: 0, givenName: '', gender: 'female' }]);
  const [focusRowKey, setFocusRowKey] = useState<number | null>(null);

  const givenRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef(new Map<number, HTMLInputElement | null>());
  const nextRowKey = useRef(1);
  const firstRenderRef = useRef(true);
  const isChildBatch = kind === 'child' && mode === 'new' && Boolean(anchor);

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    setError(null);
    const timer = window.setTimeout(() => {
      if (mode === 'new') {
        if (kind === 'child') rowRefs.current.get(childRows[0]?.key ?? 0)?.focus();
        else givenRef.current?.focus();
      } else {
        searchRef.current?.focus();
      }
    }, 20);
    return () => window.clearTimeout(timer);
    // Focus only when the mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  useEffect(() => {
    if (focusRowKey === null) return;
    const timer = window.setTimeout(() => {
      rowRefs.current.get(focusRowKey)?.focus();
      setFocusRowKey(null);
    }, 20);
    return () => window.clearTimeout(timer);
  }, [focusRowKey]);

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

  const addChildRow = () => {
    if (childRows.length >= MAX_CHILD_ROWS) return;
    const key = nextRowKey.current;
    nextRowKey.current += 1;
    setChildRows((rows) => [...rows, { key, givenName: '', gender: 'female' }]);
    setFocusRowKey(key);
    if (error) setError(null);
  };

  const updateChildRow = (key: number, patch: Partial<Pick<ChildDraft, 'givenName' | 'gender'>>) => {
    setChildRows((rows) => rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    if (error) setError(null);
  };

  const removeChildRow = (key: number) => {
    setChildRows((rows) => {
      if (rows.length <= 1) return rows;
      return rows.filter((row) => row.key !== key);
    });
    if (error) setError(null);
  };

  const readyChildRows = childRows.filter((row) => row.givenName.trim().length > 0);

  const submitNew = (event: FormEvent) => {
    event.preventDefault();
    if (isChildBatch) {
      if (readyChildRows.length === 0) {
        setError(t('relations.errorChildNameRequired'));
        rowRefs.current.get(childRows[0]?.key ?? 0)?.focus();
        return;
      }
      const inputs: PersonInput[] = readyChildRows.map((row) => ({
        givenName: row.givenName.trim(),
        familyName: familyName.trim(),
        gender: row.gender,
        deceased: false,
        birthDate: '',
        deathDate: '',
      }));
      const result = onSubmit({
        mode: 'new',
        kind: 'child',
        inputs,
        otherParentId: otherParentId || null,
      });
      if (result) setError(result);
      return;
    }
    if (!givenName.trim() && !familyName.trim()) {
      setError(t('relations.errorNameRequired'));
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
      inputs: [input],
      otherParentId: kind === 'child' ? otherParentId || null : null,
    });
    if (result) setError(result);
  };

  const submitLink = (event: FormEvent) => {
    event.preventDefault();
    if (!linkSelectedId) {
      setError(t('relations.errorChoosePerson'));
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

  const copy = {
    eyebrow: t(COPY[kind].eyebrow),
    cta: t(COPY[kind].cta),
    linkCta: t(COPY[kind].linkCta),
    newTitle: t(COPY[kind].newTitle),
  };
  const title =
    isStandalone || !anchor
      ? copy.newTitle
      : kind === 'partner'
        ? t('relations.titleAddPartnerTo', { name: shortName(anchor) })
        : kind === 'child'
          ? t(mode === 'new' ? 'relations.titleAddChildrenTo' : 'relations.titleAddChildTo', {
              name: shortName(anchor),
            })
          : t('relations.titleAddParentTo', { name: shortName(anchor) });

  let subtitle: string;
  if (isStandalone || !anchor) {
    subtitle = t('relations.subtitleStandalone');
  } else if (kind === 'partner') {
    subtitle = t('relations.subtitlePartner', { name: shortName(anchor) });
  } else if (kind === 'child') {
    const partnerName = partnerOptions[0]?.name ?? '';
    subtitle = partnerOptions.length > 0
      ? t('relations.subtitleChildWithPartner', { name: shortName(anchor), partner: partnerName })
      : t('relations.subtitleChild', { name: shortName(anchor) });
  } else if (existingParents.length === 1) {
    subtitle = t('relations.subtitleParentSecond', {
      name: shortName(anchor),
      parent: shortName(existingParents[0]),
    });
  } else {
    subtitle = t('relations.subtitleParent', { name: shortName(anchor) });
  }

  const activeCta = mode === 'link' ? copy.linkCta : copy.cta;
  const batchCta =
    readyChildRows.length > 1
      ? tp('relations.addChildrenBatch', readyChildRows.length)
      : t('relations.ctaAddChild');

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
        <div className="mode-tabs" role="tablist" aria-label={t('relations.modeTabsAria')}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'new'}
            className={`mode-tab ${mode === 'new' ? 'is-active' : ''}`}
            onClick={() => setMode('new')}
          >
            <Icon name="userPlus" size={17} /> {t('relations.tabNewPerson')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'link'}
            className={`mode-tab ${mode === 'link' ? 'is-active' : ''}`}
            onClick={() => setMode('link')}
          >
            <Icon name="focus" size={17} /> {t('relations.tabLinkExisting')}
          </button>
        </div>
      )}

      {isChildBatch ? (
        <form className="relation-form relation-form--children" onSubmit={submitNew} noValidate>
          {anchor && partnerOptions.length > 0 ? (
            <label className="field field--full">
              <span className="field-label">{t('relations.otherParent')}</span>
              <select
                className="input select"
                value={otherParentId}
                onChange={(event) => handleOtherParentChange(event.target.value)}
              >
                {partnerOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {t('relations.withPerson', { name: option.name })}
                  </option>
                ))}
                <option value="">{t('relations.noSecondParent')}</option>
              </select>
              <span className="field-hint">{t('relations.otherParentPreselectedHint', { name: shortName(anchor) })}</span>
            </label>
          ) : (
            anchor && (
              <div className="field-static">
                <Icon name="info" size={15} /> {t('relations.noPartnerBatchHint', { name: shortName(anchor) })}
              </div>
            )
          )}

          <label className="field field--full">
            <span className="field-label">
              {t('relations.familyName')} <em>{t('relations.optionalUsedForAll')}</em>
            </span>
            <input
              className="input"
              value={familyName}
              onChange={(event) => {
                setFamilyName(event.target.value);
                setFamilyTouched(true);
                if (error) setError(null);
              }}
              placeholder={t('relations.placeholderFamilyName')}
              maxLength={120}
              autoComplete="off"
            />
          </label>

          <div className="child-rows-head">
            <span className="field-label">{t('relations.children')}</span>
            <span className="child-rows-hint">{t('relations.childrenHint')}</span>
          </div>

          <div className="child-rows">
            {childRows.map((row, index) => (
              <div className="child-row" key={row.key}>
                <span className="child-row-number" aria-hidden="true">
                  {index + 1}
                </span>
                <input
                  ref={(element) => {
                    rowRefs.current.set(row.key, element);
                  }}
                  className="input child-row-name"
                  value={row.givenName}
                  onChange={(event) => updateChildRow(row.key, { givenName: event.target.value })}
                  placeholder={index === 0 ? t('relations.childNamePlaceholderFirst') : t('relations.childNamePlaceholderOther')}
                  aria-label={t('relations.childNameAria', { number: index + 1 })}
                  maxLength={120}
                  autoComplete="off"
                  data-autofocus={index === 0 ? 'true' : undefined}
                />
                <div className="segmented segmented--sex" role="group" aria-label={t('relations.childSexAria', { number: index + 1 })}>
                  {GENDERS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={`sex-pill sex-pill--${option} ${row.gender === option ? 'is-active' : ''}`}
                      aria-pressed={row.gender === option}
                      onClick={() => updateChildRow(row.key, { gender: option })}
                    >
                      <span className="gender-symbol">{GENDER_SYMBOL[option]}</span>
                      {genderLabel(option)}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="icon-btn child-row-remove"
                  aria-label={t('relations.removeChildAria', { number: index + 1 })}
                  title={t('relations.removeRowTitle')}
                  disabled={childRows.length === 1}
                  onClick={() => removeChildRow(row.key)}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            className="btn btn-soft btn-small add-child-row-btn"
            onClick={addChildRow}
            disabled={childRows.length >= MAX_CHILD_ROWS}
          >
            <Icon name="plus" size={16} /> {t('relations.addAnotherChild')}
          </button>
          <p className="field-hint">
            {t('relations.childBatchHint', { name: anchor ? shortName(anchor) : t('relations.theParent') })}
          </p>

          {error && (
            <p className="form-error" role="alert">
              <Icon name="alert" size={15} /> {error}
            </p>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="submit" className="btn btn-primary">
              <Icon name="plus" size={18} /> {batchCta}
            </button>
          </div>
        </form>
      ) : mode === 'new' || !supportsLink ? (
        <form className="relation-form" onSubmit={submitNew} noValidate>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">{t('relations.givenNames')}</span>
              <input
                ref={givenRef}
                className="input"
                value={givenName}
                onChange={(event) => {
                  setGivenName(event.target.value);
                  if (error) setError(null);
                }}
                placeholder={t('relations.placeholderGivenName')}
                maxLength={120}
                autoComplete="off"
                data-autofocus="true"
              />
            </label>
            <label className="field">
              <span className="field-label">{t('relations.familyName')}</span>
              <input
                className="input"
                value={familyName}
                onChange={(event) => {
                  setFamilyName(event.target.value);
                  setFamilyTouched(true);
                  if (error) setError(null);
                }}
                placeholder={t('relations.placeholderFamilyName')}
                maxLength={120}
                autoComplete="off"
              />
            </label>
          </div>

          {kind === 'child' && anchor && (
            <label className="field field--full">
              <span className="field-label">{t('relations.otherParent')}</span>
              {partnerOptions.length > 0 ? (
                <select
                  className="input select"
                  value={otherParentId}
                  onChange={(event) => handleOtherParentChange(event.target.value)}
                >
                  {partnerOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {t('relations.withPerson', { name: option.name })}
                    </option>
                  ))}
                  <option value="">{t('relations.noSecondParent')}</option>
                </select>
              ) : (
                <div className="field-static">
                  <Icon name="info" size={15} /> {t('relations.noPartnerSingleHint', { name: shortName(anchor) })}
                </div>
              )}
            </label>
          )}

          <fieldset className="field field--full fieldset">
            <legend className="field-label">{t('relations.sex')}</legend>
            <div className="segmented segmented--gender" role="group" aria-label={t('relations.sex')}>
              {GENDERS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`gender-pill gender-pill--${option} ${gender === option ? 'is-active' : ''}`}
                  aria-pressed={gender === option}
                  onClick={() => setGender(option)}
                >
                  <span className="gender-symbol">{GENDER_SYMBOL[option]}</span>
                  {genderLabel(option)}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="field field--full fieldset">
            <legend className="field-label">{t('relations.lifeStatus')}</legend>
            <div className="status-toggle" role="group" aria-label={t('relations.lifeStatus')}>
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
                  <strong>{t('relations.living')}</strong>
                  <small>{t('relations.livingHint')}</small>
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
                  <strong>{t('relations.deceased')}</strong>
                  <small>{t('relations.deceasedHint')}</small>
                </span>
              </button>
            </div>
          </fieldset>

          <div className="form-grid">
            <label className={`field ${!deceased ? 'field--full' : ''}`}>
              <span className="field-label">
                {t('relations.birthDate')} <em>{t('relations.optional')}</em>
              </span>
              <input
                className="input"
                value={birthDate}
                onChange={(event) => setBirthDate(event.target.value)}
                placeholder={t('relations.birthDatePlaceholder')}
                maxLength={60}
                autoComplete="off"
              />
            </label>
            {deceased && (
              <label className="field">
                <span className="field-label">
                  {t('relations.deathDate')} <em>{t('relations.optional')}</em>
                </span>
                <input
                  className="input"
                  value={deathDate}
                  onChange={(event) => setDeathDate(event.target.value)}
                  placeholder={t('relations.deathDatePlaceholder')}
                  maxLength={60}
                  autoComplete="off"
                />
              </label>
            )}
          </div>
          <p className="field-hint">{t('relations.datesHint')}</p>

          {error && (
            <p className="form-error" role="alert">
              <Icon name="alert" size={15} /> {error}
            </p>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t('common.cancel')}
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
              <span className="field-label">{t('relations.otherParent')}</span>
              <select
                className="input select"
                value={otherParentId}
                onChange={(event) => handleOtherParentChange(event.target.value)}
              >
                {partnerOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {t('relations.withPerson', { name: option.name })}
                  </option>
                ))}
                <option value="">{t('relations.noSecondParent')}</option>
              </select>
            </label>
          )}

          <div className="field field--full">
            <label className="field-label" htmlFor="link-search">
              {t('relations.findExistingLabel')}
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
                placeholder={t('relations.searchPlaceholder')}
                autoComplete="off"
                data-autofocus="true"
              />
            </div>
          </div>

          <div className="picker-list" role="listbox" aria-label={t('relations.pickerAria')}>
            {candidates.length === 0 ? (
              <div className="picker-empty">
                <Icon name="info" size={18} />
                <span>
                  {kind === 'partner'
                    ? t('relations.emptyPartner')
                    : kind === 'child'
                      ? t('relations.emptyChild')
                      : t('relations.emptyParent')}
                </span>
              </div>
            ) : filteredCandidates.length === 0 ? (
              <div className="picker-empty">
                <Icon name="search" size={18} />
                <span>{t('relations.noMatch', { query: linkQuery.trim() })}</span>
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
              <Icon name="info" size={15} /> {t('relations.linkNotePrefix')}{' '}
              <strong>{displayName(selectedLinkPerson)}</strong>{' '}
              {t(
                kind === 'partner'
                  ? 'relations.linkNoteAsPartner'
                  : kind === 'child'
                    ? 'relations.linkNoteAsChild'
                    : 'relations.linkNoteAsParent',
              )}
            </p>
          )}

          {error && (
            <p className="form-error" role="alert">
              <Icon name="alert" size={15} /> {error}
            </p>
          )}

          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t('common.cancel')}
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