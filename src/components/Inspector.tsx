import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { FamilyProject, Gender, Person, PersonPatch, RelationKind } from '../shared/types';
import { GENDER_LABELS, GENDERS } from '../shared/types';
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
  nonbinary: 'N',
  unknown: '?',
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
      if (mountedRef.current) setPhotoError(error instanceof Error ? error.message : 'Could not use that photo.');
    } finally {
      if (mountedRef.current) {
        setPhotoBusy(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    }
  };

  const PersonChip = ({ target }: { target: Person }) => (
    <button type="button" className="person-chip" onClick={() => onSelectPerson(target.id)} title={`Open ${displayName(target)}`}>
      <Avatar person={target} size={22} />
      <span>{displayName(target)}</span>
    </button>
  );

  return (
    <aside className={`inspector inspector--${status}`} aria-label={`Details for ${fullName}`}>
      <div className="inspector-header">
        <button type="button" className="icon-btn inspector-close" onClick={onClose} aria-label="Close details">
          <Icon name="x" size={20} />
        </button>
        <p className="eyebrow inspector-eyebrow">PERSON DETAILS</p>
        <div className="inspector-identity">
          <Avatar person={person} size={68} ring />
          <div className="inspector-identity-text">
            <h2 className="inspector-name">{fullName}</h2>
            <div className="inspector-badges">
              <span className={`status-chip status-chip--${status}`}>
                <span className={`status-dot status-dot--${status}`} />
                {person.deceased ? 'Deceased' : 'Living'}
              </span>
              <span className="meta-chip">
                <span className={`gender-glyph gender-glyph--${person.gender}`}>{GENDER_SYMBOL[person.gender]}</span>
                {GENDER_LABELS[person.gender]}
              </span>
            </div>
          </div>
        </div>
        <p className="inspector-life">
          {lifespanText(person)}
          {age !== null ? ` · aged ${age}` : ''}
          {person.birthPlace ? ` · ${person.birthPlace}` : ''}
        </p>
        <div className="quick-actions" role="group" aria-label="Add a relative">
          <button type="button" className="quick-action" onClick={() => onAdd('partner')}>
            <Icon name="heart" size={17} />
            <span>Partner</span>
          </button>
          <button type="button" className="quick-action" onClick={() => onAdd('child')}>
            <Icon name="sprout" size={17} />
            <span>Child</span>
          </button>
          <button
            type="button"
            className="quick-action"
            onClick={() => onAdd('parent')}
            disabled={parentSlotsFull}
            title={parentSlotsFull ? `${fullName} already has two parents` : 'Add a parent'}
          >
            <Icon name="parent" size={17} />
            <span>Parent</span>
          </button>
        </div>
      </div>

      <div className="inspector-scroll">
        {/* ── Identity ─────────────────────────────────────────────── */}
        <section className="inspector-section">
          <SectionTitle>Name & identity</SectionTitle>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Given names</span>
              <input
                className="input"
                value={person.givenName}
                onChange={(event) => patch({ givenName: event.target.value }, 'givenName')}
                placeholder="Given names"
                maxLength={120}
                autoComplete="off"
              />
            </label>
            <label className="field">
              <span className="field-label">Family name</span>
              <input
                className="input"
                value={person.familyName}
                onChange={(event) => patch({ familyName: event.target.value }, 'familyName')}
                placeholder="Family name"
                maxLength={120}
                autoComplete="off"
              />
            </label>
          </div>

          <fieldset className="field fieldset">
            <legend className="field-label">Gender</legend>
            <div className="segmented segmented--gender segmented--compact" role="group" aria-label="Gender">
              {GENDERS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`gender-pill gender-pill--${option} ${person.gender === option ? 'is-active' : ''}`}
                  aria-pressed={person.gender === option}
                  onClick={() => patch({ gender: option }, 'gender')}
                >
                  <span className="gender-symbol">{GENDER_SYMBOL[option]}</span>
                  {GENDER_LABELS[option]}
                </button>
              ))}
            </div>
          </fieldset>
        </section>

        {/* ── Life ─────────────────────────────────────────────────── */}
        <section className="inspector-section">
          <SectionTitle>Life</SectionTitle>
          <fieldset className="field fieldset">
            <legend className="field-label">Life status</legend>
            <div className="status-toggle" role="group" aria-label="Life status">
              <button
                type="button"
                className={`status-option status-option--living ${!person.deceased ? 'is-active' : ''}`}
                aria-pressed={!person.deceased}
                onClick={() => patch({ deceased: false }, 'deceased')}
              >
                <span className="status-dot status-dot--living" />
                <span>
                  <strong>Living</strong>
                  <small>Green card</small>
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
                  <strong>Deceased</strong>
                  <small>Rose card</small>
                </span>
              </button>
            </div>
          </fieldset>

          <div className="form-grid">
            <label className={`field ${!person.deceased ? 'field--full' : ''}`}>
              <span className="field-label">
                Birth date <em>optional</em>
              </span>
              <input
                className="input"
                value={person.birthDate}
                onChange={(event) => patch({ birthDate: event.target.value }, 'birthDate')}
                placeholder="1952 or 1952-04-12"
                maxLength={60}
                autoComplete="off"
              />
            </label>
            {person.deceased && (
              <label className="field">
                <span className="field-label">
                  Death date <em>optional</em>
                </span>
                <input
                  className="input"
                  value={person.deathDate}
                  onChange={(event) => patch({ deathDate: event.target.value }, 'deathDate')}
                  placeholder="2021 or 2021-03-08"
                  maxLength={60}
                  autoComplete="off"
                />
              </label>
            )}
          </div>

          <div className="form-grid">
            <label className={`field ${!person.deceased ? 'field--full' : ''}`}>
              <span className="field-label">
                Birthplace <em>optional</em>
              </span>
              <input
                className="input"
                value={person.birthPlace}
                onChange={(event) => patch({ birthPlace: event.target.value }, 'birthPlace')}
                placeholder="City, country"
                maxLength={140}
                autoComplete="off"
              />
            </label>
            {person.deceased && (
              <label className="field">
                <span className="field-label">
                  Place of death <em>optional</em>
                </span>
                <input
                  className="input"
                  value={person.deathPlace}
                  onChange={(event) => patch({ deathPlace: event.target.value }, 'deathPlace')}
                  placeholder="City, country"
                  maxLength={140}
                  autoComplete="off"
                />
              </label>
            )}
          </div>

          <label className="field">
            <span className="field-label">
              Occupation <em>optional</em>
            </span>
            <input
              className="input"
              value={person.occupation}
              onChange={(event) => patch({ occupation: event.target.value }, 'occupation')}
              placeholder="e.g. Architect, Teacher"
              maxLength={140}
              autoComplete="off"
            />
          </label>

          <div className="photo-row">
            <Avatar person={person} size={52} />
            <div className="photo-text">
              <strong>Portrait photo</strong>
              <span>JPG, PNG or WebP — cropped to a circle and stored with this tree.</span>
            </div>
            <div className="photo-actions">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="visually-hidden"
                onChange={(event) => void handlePhotoFile(event.target.files?.[0])}
                aria-label="Upload portrait photo"
              />
              <button
                type="button"
                className="btn btn-small btn-soft"
                onClick={() => fileInputRef.current?.click()}
                disabled={photoBusy}
              >
                {photoBusy ? <span className="spinner spinner--sm" aria-hidden="true" /> : <Icon name="upload" size={15} />}
                {person.photo ? 'Replace' : 'Upload'}
              </button>
              {person.photo && (
                <button
                  type="button"
                  className="text-btn text-btn--quiet"
                  onClick={() => patch({ photo: '' }, 'photo')}
                  disabled={photoBusy}
                >
                  Remove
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
              Notes <em>optional</em>
            </span>
            <textarea
              className="input textarea"
              value={person.notes}
              onChange={(event) => patch({ notes: event.target.value }, 'notes')}
              placeholder="Stories, milestones, small details worth keeping…"
              rows={3}
              maxLength={5000}
            />
          </label>
        </section>

        {/* ── Relationships ────────────────────────────────────────── */}
        <section className="inspector-section">
          <SectionTitle>Relationships</SectionTitle>

          <div className="relation-block">
            <div className="relation-heading">
              <span className="relation-label">Parents</span>
              {parents.length > 0 && (
                <button type="button" className="text-btn text-btn--quiet" onClick={onUnlinkParents}>
                  Unlink parents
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
                <span>No parents linked yet.</span>
                <button type="button" className="text-btn" onClick={() => onAdd('parent')}>
                  <Icon name="plus" size={14} /> Add parent
                </button>
              </div>
            )}
          </div>

          <div className="relation-block">
            <div className="relation-heading">
              <span className="relation-label">Partners & children</span>
              <button type="button" className="text-btn" onClick={() => onAdd('partner')}>
                <Icon name="plus" size={14} /> Add partner
              </button>
            </div>
            {partnerLinks.length === 0 ? (
              <div className="relation-empty">
                <span>No partner linked yet.</span>
              </div>
            ) : (
              <div className="relation-cards">
                {partnerLinks.map((link) => (
                  <div className="relation-card" key={link.union.id}>
                    <div className="relation-card-top">
                      {link.partner ? (
                        <PersonChip target={link.partner} />
                      ) : (
                        <span className="single-parent-tag">Single parent</span>
                      )}
                      <button
                        type="button"
                        className="icon-btn icon-btn--tiny"
                        onClick={() => onUnlinkPartner(link)}
                        aria-label={
                          link.partner
                            ? `Unlink ${displayName(link.partner)} as partner`
                            : 'Remove this single-parent family'
                        }
                        title={link.partner ? 'Unlink partner' : 'Remove single-parent family'}
                      >
                        <Icon name="x" size={15} />
                      </button>
                    </div>
                    {link.children.length > 0 && (
                      <div className="relation-children">
                        <span className="relation-children-label">
                          {link.children.length === 1 ? '1 child' : `${link.children.length} children`}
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
                Children {childLinks.length > 0 && <span className="count-badge">{childLinks.length}</span>}
              </span>
              <button type="button" className="text-btn" onClick={() => onAdd('child')}>
                <Icon name="plus" size={14} /> Add child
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
                <span>No children yet.</span>
              </div>
            )}
          </div>

          {siblings.length > 0 && (
            <div className="relation-block">
              <div className="relation-heading">
                <span className="relation-label">Siblings</span>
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
            <Icon name="trash" size={17} /> Delete this person…
          </button>
        </div>
      </div>
    </aside>
  );
}
