import { useEffect, useRef, useState } from 'react';
import type { Person } from '../shared/types';
import { displayName } from '../shared/model';
import { lifespanText, ageAtDeath } from '../shared/dates';
import { useI18n } from '../lib/locale';
import { Avatar } from './Avatar';
import { Icon, type IconName } from './Icon';
import type { RelationKind } from '../shared/types';

interface PersonMenuProps {
  person: Person;
  anchor: { x: number; y: number };
  canAddParent: boolean;
  onClose: () => void;
  onEdit: () => void;
  onAdd: (kind: RelationKind) => void;
  onFocus: () => void;
  onDelete: () => void;
}

interface MenuItem {
  key: string;
  label: string;
  hint?: string;
  icon: IconName;
  disabled?: boolean;
  danger?: boolean;
  action: () => void;
}

const MENU_WIDTH = 276;
const ESTIMATED_HEIGHT = 372;

export function PersonMenu({
  person,
  anchor,
  canAddParent,
  onClose,
  onEdit,
  onAdd,
  onFocus,
  onDelete,
}: PersonMenuProps) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(() => {
    if (typeof window === 'undefined') return { left: anchor.x, top: anchor.y };
    const left = Math.max(12, Math.min(anchor.x, window.innerWidth - MENU_WIDTH - 12));
    const top = Math.max(12, Math.min(anchor.y, window.innerHeight - ESTIMATED_HEIGHT - 12));
    return { left, top };
  });

  useEffect(() => {
    const previous = document.activeElement;
    const first = menuRef.current?.querySelector<HTMLButtonElement>('.menu-item:not([disabled])');
    first?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    const onResize = () => onClose();
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      if (previous instanceof HTMLElement && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [onClose]);

  // Re-clamp after measuring the real menu height.
  useEffect(() => {
    const node = menuRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.bottom > window.innerHeight - 8 || rect.right > window.innerWidth - 8 || rect.left < 8 || rect.top < 8) {
      setPosition({
        left: Math.max(12, Math.min(anchor.x, window.innerWidth - rect.width - 12)),
        top: Math.max(12, Math.min(anchor.y, window.innerHeight - rect.height - 12)),
      });
    }
    // Only run once per anchor; later re-measures would fight the CSS bottom sheet on phones.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const items: Array<MenuItem | { key: string; separator: true }> = [
    { key: 'edit', label: t('personMenu.editDetails'), icon: 'pencil', action: onEdit },
    {
      key: 'partner',
      label: t('personMenu.addPartner'),
      icon: 'heart',
      action: () => onAdd('partner'),
    },
    { key: 'child', label: t('personMenu.addChild'), icon: 'sprout', action: () => onAdd('child') },
    {
      key: 'parent',
      label: t('personMenu.addParent'),
      icon: 'parent',
      disabled: !canAddParent,
      hint: canAddParent ? undefined : t('personMenu.alreadyTwoParents'),
      action: () => onAdd('parent'),
    },
    { key: 'sep', separator: true },
    { key: 'focus', label: t('personMenu.centreOnPerson'), icon: 'focus', action: onFocus },
    { key: 'sep2', separator: true },
    { key: 'delete', label: t('personMenu.deletePerson'), icon: 'trash', danger: true, action: onDelete },
  ];

  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('.menu-item:not([disabled])') ?? []);
    if (buttons.length === 0) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'ArrowDown'
        ? buttons[(index + 1 + buttons.length) % buttons.length]
        : buttons[(index - 1 + buttons.length) % buttons.length];
    next.focus();
  };

  const age = ageAtDeath(person);

  return (
    <div className="menu-layer" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={menuRef}
        className="person-menu"
        role="menu"
        aria-label={t('personMenu.actionsFor', { name: displayName(person) })}
        style={{ left: position.left, top: position.top, width: MENU_WIDTH }}
        onKeyDown={onMenuKeyDown}
        onContextMenu={(event) => event.preventDefault()}
      >
        <div className="menu-person">
          <Avatar person={person} size={42} />
          <div className="menu-person-text">
            <strong>{displayName(person)}</strong>
            <span>
              {lifespanText(person)}
              {age !== null ? ` ${t('inspector.aged', { age })}` : ''}
            </span>
          </div>
        </div>
        <div className="menu-list">
          {items.map((item) =>
            'separator' in item ? (
              <div key={item.key} className="menu-separator" role="separator" />
            ) : (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                className={`menu-item ${item.danger ? 'menu-item--danger' : ''}`}
                disabled={item.disabled}
                onClick={() => {
                  item.action();
                }}
              >
                <span className="menu-item-icon">
                  <Icon name={item.icon} size={18} />
                </span>
                <span className="menu-item-label">
                  {item.label}
                  {item.hint && <small>{item.hint}</small>}
                </span>
              </button>
            ),
          )}
        </div>
      </div>
    </div>
  );
}
