import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FamilyProject, Gender, Person, PersonPatch, RelationKind } from '../shared/types';
import { GENDERS } from '../shared/types';
import { displayName } from '../shared/model';
import { ageAtDeath, lifespanText } from '../shared/dates';
import {
  getChildLinks,
  getParents,
  getPartnerLinks,
  getSiblings,
  type PartnerLink,
} from '../shared/ops';
import { resizePhotoFile } from '../lib/image';
import { useI18n } from '../lib/locale';
import { Avatar } from './Avatar';
import { Icon } from './Icon';

interface InspectorProps {
  project: FamilyProject;
  person: Person;
  onClose: () => void;
  onUpdate: (personId: string, patch: PersonPatch, fieldKey: string) => void;
  onAdd: (kind: RelationKind) => void;
  onSelectPerson: (personId: string) => void;
  onUnlinkPartner: (link: PartnerLink) => void;
  onUnlinkParents: () => void;
  onDelete: () => void;
}

const GENDER_SYMBOL: Record<Gender, string> = {
  female: '♀',
  male: '♂',
};

function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="inspector-section-title">
      <h3>{children}</h3>
      {aside}
    </div>
  );
}

export function Inspector({
  project,
  person,
  onClose,
  onUpdate,
  onAdd,
  onSelectPerson,
  onUnlinkPartner,
  onUnlinkParents,
  onDelete,
}: InspectorProps) {
  const { t, tp } = useI18n();
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const parents = getParents(project, person.id);
  const parentSlotsFull = parents.length >= 2;
  const partnerLinks = getPartnerLinks(project, person.id);
  const childLinks = getChildLinks(project, person.id);
  const siblings = getSiblings(project, person.id);
  const age = ageAtDeath(person);
  const status = person.deceased ? 'deceased' : 'living';
  const fullName = displayName(person);
  const genderLabel = (gender: Gender) =>
    t(gender === 'female' ? 'common.genderFemale' : 'common.genderMale');

  const patch = (changes: PersonPatch, fieldKey: string) => onUpdate(person.id, changes, fieldKey);

  const handlePhotoFile = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const dataUrl = await resizePhotoFile(file);
      if (!mountedRef.current) return;
      onUpdate(person.id, { photo: dataUrl }, 'photo');
    } catch (error) {
      if (mountedRef.current) setPhotoError(error instanceof Error ? error.message : t('inspector.photoError'));
    } finally {
      if (mountedRef.current) {
        setPhotoBusy(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    }
  };

  const PersonChip = ({ target }: { target: Person }) => {
    const { t: tChip } = useI18n();
    return (
      <button
        type="button"
        className="person-chip"
        onClick={() => onSelectPerson(target.id)}
        title={tChip('inspector.openPerson', { name: displayName(target) })}
      >
        <Avatar person={target} size={22} />
        <span>{displayName(target)}</span>
      </button>
    );
  };

  return (
    <aside className={`inspector inspector--${status}`} aria-label={t('inspector.detailsFor', { name: fullName })}>
      <div className="inspector-header">
        <button type="button" className="icon-btn inspector-close" onClick={onClose} aria-label={t('inspector.closeDetails')}>
          <Icon name="x" size={20} />
        </button>
        <p className="eyebrow inspector-eyebrow">{t('inspector.eyebrow')}</p>
        <div className="inspector-identity">
          <Avatar person={person} size={68} ring />
          <div className="inspector-identity-text">
            <h2 className="inspector-name">{fullName}</h2>
            <div className="inspector-badges">
              <span className={`status-chip status-chip--${status}`}>
                <span className={`status-dot status-dot--${status}`} />
                {person.deceased ? t('inspector.deceased') : t('inspector.living')}
              </span>
              <span className="meta-chip">
                <span className={`gender-glyph gender-glyph--${person.gender}`}>{GENDER_SYMBOL[person.gender]}</span>
                {genderLabel(person.gender)}
              </span>
            </div>
          </div>
        </div>
        <p className="inspector-life">
          {lifespanText(person)}
          {age !== null ? ` ${t('inspector.aged', { age })}` : ''}
          {person.birthPlace ? ` · ${person.birthPlace}` : ''}
        </p>
        <div className="quick-actions" role="group" aria-label={t('inspector.addRelative')}>
          <button type="button" className="quick-action" onClick={() => onAdd('partner')}>
            <Icon name="heart" size={17} />
            <span>{t('inspector.partner')}</span>
          </button>
          <button type="button" className="quick-action" onClick={() => onAdd('child')}>
            <Icon name="sprout" size={17} />
            <span>{t('inspector.child')}</span>
          </button>
          <button
            type="button"
            className="quick-action"
            onClick={() => onAdd('parent')}
            disabled={parentSlotsFull}
            title={parentSlotsFull ? t('inspector.twoParentsTitle', { name: fullName }) : t('inspector.addParentTitle')}
          >
            <Icon name="parent" size={17} />
            <span>{t('inspector.parent')}</span>
          </button>
        </div>
      </div>

      <div className="inspector-scroll">
        {/* ── Identity ─────────────────────────────────────────────── */}
        <section className="inspector-section">
          <SectionTitle>{t('inspector.sectionIdentity')}</SectionTitle>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">{t('inspector.givenNames')}</span>
              <input
                className="input"
                value={person.givenName}
                onChange={(event) => patch({ givenName: event.target.value }, 'givenName')}
                placeholder={t('inspector.givenNames')}
                maxLength={120}
                autoComplete="off"
              />
            </label>
            <label className="field">
              <span className="field-label">{t('inspector.familyName')}</span>
              <input
                className="input"
                value={person.familyName}
                onChange={(event) => patch({ familyName: event.target.value }, 'familyName')}
                placeholder={t('inspector.familyName')}
                maxLength={120}
                autoComplete="off"
              />
            </label>
          </div>

          <fieldset className="field fieldset">
            <legend className="field-label">{t('inspector.sex')}</legend>
            <div className="segmented segmented--gender segmented--compact" role="group" aria-label={t('inspector.sex')}>
              {GENDERS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`gender-pill gender-pill--${option} ${person.gender === option ? 'is-active' : ''}`}
                  aria-pressed={person.gender === option}
                  onClick={() => patch({ gender: option }, 'gender')}
                >
                  <span className="gender-symbol">{GENDER_SYMBOL[option]}</span>
                  {genderLabel(option)}
                </button>
              ))}
            </div>
          </fieldset>
        </section>

        {/* ── Life ─────────────────────────────────────────────────── */}
        <section className="inspector-section">
          <SectionTitle>{t('inspector.sectionLife')}</SectionTitle>
          <fieldset className="field fieldset">
            <legend className="field-label">{t('inspector.lifeStatus')}</legend>
            <div className="status-toggle" role="group" aria-label={t('inspector.lifeStatus')}>
              <button
                type="button"
                className={`status-option status-option--living ${!person.deceased ? 'is-active' : ''}`}
                aria-pressed={!person.deceased}
                onClick={() => patch({ deceased: false }, 'deceased')}
              >
                <span className="status-dot status-dot--living" />
                <span>
                  <strong>{t('inspector.living')}</strong>
                  <small>{t('inspector.greenCard')}</small>
                </span>
              </button>
              <button
                type="button"
                className={`status-option status-option--deceased ${person.deceased ? 'is-active' : ''}`}
                aria-pressed={person.deceased}
                onClick={() => patch({ deceased: true }, 'deceased')}
              >
                <span className="status-dot status-dot--deceased" />
                <span>
                  <strong>{t('inspector.deceased')}</strong>
                  <small>{t('inspector.roseCard')}</small>
                </span>
              </button>
            </div>
          </fieldset>

          <div className="form-grid">
            <label className={`field ${!person.deceased ? 'field--full' : ''}`}>
              <span className="field-label">
                {t('inspector.birthDate')} <em>{t('inspector.optionalDate')}</em>
              </span>
              <input
                className="input"
                value={person.birthDate}
                onChange={(event) => patch({ birthDate: event.target.value }, 'birthDate')}
                placeholder={t('inspector.birthDatePlaceholder')}
                maxLength={60}
                autoComplete="off"
              />
            </label>
            {person.deceased && (
              <label className="field">
                <span className="field-label">
                  {t('inspector.deathDate')} <em>{t('inspector.optionalDate')}</em>
                </span>
                <input
                  className="input"
                  value={person.deathDate}
                  onChange={(event) => patch({ deathDate: event.target.value }, 'deathDate')}
                  placeholder={t('inspector.deathDatePlaceholder')}
                  maxLength={60}
                  autoComplete="off"
                />
              </label>
            )}
          </div>

          <div className="form-grid">
            <label className={`field ${!person.deceased ? 'field--full' : ''}`}>
              <span className="field-label">
                {t('inspector.birthPlace')} <em>{t('inspector.optionalPlace')}</em>
              </span>
              <input
                className="input"
                value={person.birthPlace}
                onChange={(event) => patch({ birthPlace: event.target.value }, 'birthPlace')}
                placeholder={t('inspector.cityCountryPlaceholder')}
                maxLength={140}
                autoComplete="off"
              />
            </label>
            {person.deceased && (
              <label className="field">
                <span className="field-label">
                  {t('inspector.deathPlace')} <em>{t('inspector.optionalPlace')}</em>
                </span>
                <input
                  className="input"
                  value={person.deathPlace}
                  onChange={(event) => patch({ deathPlace: event.target.value }, 'deathPlace')}
                  placeholder={t('inspector.cityCountryPlaceholder')}
                  maxLength={140}
                  autoComplete="off"
                />
              </label>
            )}
          </div>

          <label className="field">
            <span className="field-label">
              {t('inspector.occupation')} <em>{t('inspector.optionalOccupation')}</em>
            </span>
            <input
              className="input"
              value={person.occupation}
              onChange={(event) => patch({ occupation: event.target.value }, 'occupation')}
              placeholder={t('inspector.occupationPlaceholder')}
              maxLength={140}
              autoComplete="off"
            />
          </label>

          <div className="photo-row">
            <Avatar person={person} size={52} />
            <div className="photo-text">
              <strong>{t('inspector.portraitPhoto')}</strong>
              <span>{t('inspector.photoHint')}</span>
            </div>
            <div className="photo-actions">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="visually-hidden"
                onChange={(event) => void handlePhotoFile(event.target.files?.[0])}
                aria-label={t('inspector.uploadPhotoAria')}
              />
              <button
                type="button"
                className="btn btn-small btn-soft"
                onClick={() => fileInputRef.current?.click()}
                disabled={photoBusy}
              >
                {photoBusy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="upload" size={15} />}
                {person.photo ? t('inspector.replace') : t('inspector.upload')}
              </button>
              {person.photo && (
                <button
                  type="button"
                  className="text-btn text-btn--quiet"
                  onClick={() => patch({ photo: '' }, 'photo')}
                  disabled={photoBusy}
                >
                  {t('common.remove')}
                </button>
              )}
            </div>
          </div>
          {photoError && (
            <p className="form-error" role="alert">
              <Icon name="alert" size={15} /> {photoError}
            </p>
          )}

          <label className="field">
            <span className="field-label">
              {t('inspector.notes')} <em>{t('inspector.optionalNotes')}</em>
            </span>
            <textarea
              className="input textarea"
              value={person.notes}
              onChange={(event) => patch({ notes: event.target.value }, 'notes')}
              placeholder={t('inspector.notesPlaceholder')}
              rows={3}
              maxLength={5000}
            />
          </label>
        </section>

        {/* ── Relationships ────────────────────────────────────────── */}
        <section className="inspector-section">
          <SectionTitle>{t('inspector.sectionRelationships')}</SectionTitle>

          <div className="relation-block">
            <div className="relation-heading">
              <span className="relation-label">{t('inspector.parents')}</span>
              {parents.length > 0 && (
                <button type="button" className="text-btn text-btn--quiet" onClick={onUnlinkParents}>
                  {t('inspector.unlinkParents')}
                </button>
              )}
            </div>
            {parents.length > 0 ? (
              <div className="chip-list">
                {parents.map((parent) => (
                  <PersonChip key={parent.id} target={parent} />
                ))}
              </div>
            ) : (
              <div className="relation-empty">
                <span>{t('inspector.noParents')}</span>
                <button type="button" className="text-btn" onClick={() => onAdd('parent')}>
                  <Icon name="plus" size={14} /> {t('inspector.addParent')}
                </button>
              </div>
            )}
          </div>

          <div className="relation-block">
            <div className="relation-heading">
              <span className="relation-label">{t('inspector.partnersAndChildren')}</span>
              <button type="button" className="text-btn" onClick={() => onAdd('partner')}>
                <Icon name="plus" size={14} /> {t('inspector.addPartner')}
              </button>
            </div>
            {partnerLinks.length === 0 ? (
              <div className="relation-empty">
                <span>{t('inspector.noPartner')}</span>
              </div>
            ) : (
              <div className="relation-cards">
                {partnerLinks.map((link) => (
                  <div className="relation-card" key={link.union.id}>
                    <div className="relation-card-top">
                      {link.partner ? (
                        <PersonChip target={link.partner} />
                      ) : (
                        <span className="single-parent-tag">{t('inspector.singleParent')}</span>
                      )}
                      <button
                        type="button"
                        className="icon-btn icon-btn--tiny"
                        onClick={() => onUnlinkPartner(link)}
                        aria-label={
                          link.partner
                            ? t('inspector.unlinkPartnerAria', { name: displayName(link.partner) })
                            : t('inspector.removeSingleParentAria')
                        }
                        title={link.partner ? t('inspector.unlinkPartnerTitle') : t('inspector.removeSingleParentTitle')}
                      >
                        <Icon name="x" size={15} />
                      </button>
                    </div>
                    {link.children.length > 0 && (
                      <div className="relation-children">
                        <span className="relation-children-label">
                          {tp('inspector.childCount', link.children.length)}
                        </span>
                        <div className="chip-list chip-list--small">
                          {link.children.map((child) => (
                            <PersonChip key={child.id} target={child} />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="relation-block">
            <div className="relation-heading">
              <span className="relation-label">
                {t('inspector.children')} {childLinks.length > 0 && <span className="count-badge">{childLinks.length}</span>}
              </span>
              <button type="button" className="text-btn" onClick={() => onAdd('child')}>
                <Icon name="plus" size={14} /> {t('inspector.addChild')}
              </button>
            </div>
            {childLinks.length > 0 ? (
              <div className="chip-list">
                {childLinks.map(({ person: child }) => (
                  <PersonChip key={child.id} target={child} />
                ))}
              </div>
            ) : (
              <div className="relation-empty">
                <span>{t('inspector.noChildren')}</span>
              </div>
            )}
          </div>

          {siblings.length > 0 && (
            <div className="relation-block">
              <div className="relation-heading">
                <span className="relation-label">{t('inspector.siblings')}</span>
              </div>
              <div className="chip-list">
                {siblings.map((sibling) => (
                  <PersonChip key={sibling.id} target={sibling} />
                ))}
              </div>
            </div>
          )}
        </section>

        <div className="inspector-danger">
          <button type="button" className="btn btn-danger-ghost btn-block" onClick={onDelete}>
            <Icon name="trash" size={17} /> {t('inspector.deletePerson')}
          </button>
        </div>
      </div>
    </aside>
  );
}