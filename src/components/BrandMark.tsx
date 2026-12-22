interface BrandMarkProps {
  size?: number;
  withWordmark?: boolean;
  className?: string;
}

/** Rootline's emblem: a small golden family branch inside a deep-green seal. */
export function BrandMark({ size = 36, withWordmark = false, className }: BrandMarkProps) {
  return (
    <span className={`brand ${className ?? ''}`}>
      <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <circle cx="24" cy="24" r="23" fill="#1F3A32" />
        <circle cx="24" cy="24" r="20.5" fill="none" stroke="#EAC58B" strokeOpacity="0.35" strokeWidth="1" />
        <path
          d="M24 18.5V25M15.5 25H32.5M15.5 25V31.5M32.5 25V31.5"
          fill="none"
          stroke="#F5EFE4"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <circle cx="24" cy="16" r="3.4" fill="#EAC58B" />
        <circle cx="15.5" cy="33.5" r="3.4" fill="#F5EFE4" />
        <circle cx="32.5" cy="33.5" r="3.4" fill="#F5EFE4" />
      </svg>
      {withWordmark && <span className="brand-word">Rootline</span>}
    </span>
  );
}
