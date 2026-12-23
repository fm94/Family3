import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { FamilyProject } from '../shared/types';
import { displayName } from '../shared/model';
import { lifespanText } from '../shared/dates';
import { useI18n } from '../lib/locale';
import { Avatar } from './Avatar';
import { Icon } from './Icon';

interface SearchBoxProps {
  project: FamilyProject;
  onPick: (personId: string) => void;
  onClose?: () => void;
  autoFocus?: boolean;
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Family-member finder. Picking a result selects the person, opens details and centres their card. */
export function SearchBox({ project, onPick, onClose, autoFocus = false }: SearchBoxProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const results = useMemo(() => {
    const q = normalize(query);
    if (!q) return [];
    const scored = project.people
      .map((person) => {
        const full = normalize(`${person.givenName} ${person.familyName}`);
        const given = normalize(person.givenName);
        const family = normalize(person.familyName);
        let score = -1;
        if (given.startsWith(q) || family.startsWith(q)) score = 0;
        else if (full.startsWith(q)) score = 1;
        else if (full.includes(q)) score = 2;
        return { person, score };
      })
      .filter((entry) => entry.score >= 0)
      .sort((a, b) => a.score - b.score || displayName(a.person).localeCompare(displayName(b.person), undefined, { sensitivity: 'base' }));
    return scored.slice(0, 9).map((entry) => entry.person);
  }, [project.people, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (autoFocus) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [autoFocus]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const pick = (personId: string) => {
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
    onPick(personId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      if (results.length > 0) setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length > 0) setActiveIndex((index) => (index - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const picked = results[activeIndex];
      if (open && picked) pick(picked.id);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (query) {
        setQuery('');
        setOpen(false);
      } else {
        setOpen(false);
        inputRef.current?.blur();
        onClose?.();
      }
    }
  };

  const showDropdown = open && query.trim().length > 0;

  return (
    <div className={`searchbox ${showDropdown ? 'is-open' : ''}`} ref={rootRef}>
      <div className="searchbox-field">
        <Icon name="search" size={17} />
        <input
          ref={inputRef}
          className="searchbox-input"
          type="text"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={t('search.placeholder')}
          aria-label={t('search.ariaLabel')}
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showDropdown && results[activeIndex] ? `${listId}-${activeIndex}` : undefined}
          autoComplete="off"
          spellCheck={false}
        />
        {query && (
          <button
            type="button"
            className="searchbox-clear"
            aria-label={t('search.clear')}
            onClick={() => {
              setQuery('');
              setOpen(false);
              inputRef.current?.focus();
            }}
          >
            <Icon name="x" size={14} />
          </button>
        )}
      </div>
      {showDropdown && (
        <div className="search-results" id={listId} role="listbox" aria-label={t('search.resultsLabel')}>
          {results.length === 0 ? (
            <div className="search-empty">
              <Icon name="search" size={17} />
              <span>{t('search.noMatch', { query: query.trim() })}</span>
            </div>
          ) : (
            results.map((person, index) => (
              <button
                key={person.id}
                id={`${listId}-${index}`}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={`search-result ${index === activeIndex ? 'is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => pick(person.id)}
              >
                <Avatar person={person} size={32} />
                <span className="search-result-text">
                  <strong>{displayName(person)}</strong>
                  <small>{lifespanText(person)}</small>
                </span>
                <span className={`status-dot status-dot--${person.deceased ? 'deceased' : 'living'}`} />
              </button>
            ))
          )}
          <div className="search-hint">
            <kbd>↑</kbd>
            <kbd>↓</kbd> {t('search.hintBrowse')} <span>·</span> <kbd>Enter</kbd> {t('search.hintOpen')}
          </div>
        </div>
      )}
    </div>
  );
}
