import type { CSSProperties } from 'react';
import type { Person } from '../shared/types';
import { initialsOf } from '../shared/model';

interface AvatarProps {
  person: Pick<Person, 'givenName' | 'familyName' | 'deceased' | 'photo'>;
  size?: number;
  className?: string;
  /** Soft halo around the avatar; useful on headers. */
  ring?: boolean;
}

/** Round initials/photo avatar that turns emerald for living people and rose for deceased. */
export function Avatar({ person, size = 40, className, ring = false }: AvatarProps) {
  const status = person.deceased ? 'deceased' : 'living';
  const style: CSSProperties = {
    width: size,
    height: size,
    fontSize: Math.max(11, Math.round(size * 0.36)),
  };
  return (
    <span
      className={`avatar avatar--${status} ${ring ? 'avatar--ring' : ''} ${className ?? ''}`}
      style={style}
      aria-hidden="true"
    >
      {person.photo ? (
        <img src={person.photo} alt="" draggable={false} />
      ) : (
        <span className="avatar-initials">{initialsOf(person)}</span>
      )}
    </span>
  );
}
