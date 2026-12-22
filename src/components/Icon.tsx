import type { CSSProperties, ReactNode } from 'react';

export type IconName =
  | 'plus'
  | 'minus'
  | 'x'
  | 'undo'
  | 'redo'
  | 'download'
  | 'search'
  | 'arrowLeft'
  | 'arrowUp'
  | 'chevronDown'
  | 'chevronRight'
  | 'more'
  | 'moreHorizontal'
  | 'trash'
  | 'pencil'
  | 'user'
  | 'userPlus'
  | 'heart'
  | 'sprout'
  | 'parent'
  | 'focus'
  | 'fit'
  | 'help'
  | 'image'
  | 'fileText'
  | 'code'
  | 'upload'
  | 'check'
  | 'alert'
  | 'info'
  | 'copy'
  | 'folder'
  | 'sparkles'
  | 'refresh'
  | 'calendar'
  | 'mapPin'
  | 'save'
  | 'eye'
  | 'cloudCheck';

const ICONS: Record<IconName, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  x: <path d="M6 6l12 12M18 6L6 18" />,
  undo: <path d="M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
  redo: <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />,
  download: <path d="M12 4v11M8 11l4 4 4-4M5 20h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.8" />
      <path d="M20 20l-3.6-3.6" />
    </>
  ),
  arrowLeft: <path d="M19 12H5M11 6l-6 6 6 6" />,
  arrowUp: <path d="M12 19V5M6 11l6-6 6 6" />,
  chevronDown: <path d="M6 9l6 6 6-6" />,
  chevronRight: <path d="M9 6l6 6-6 6" />,
  more: (
    <>
      <circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  moreHorizontal: (
    <>
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </>
  ),
  trash: <path d="M4 7h16M9 7V5.2c0-.7.5-1.2 1.2-1.2h3.6c.7 0 1.2.5 1.2 1.2V7M6.5 7l.9 12.2c.1.9.8 1.6 1.7 1.6h5.8c.9 0 1.6-.7 1.7-1.6L17.5 7M10 11v5.5M14 11v5.5" />,
  pencil: <path d="M4 20h4.2L19.5 8.7a1.8 1.8 0 0 0 0-2.5l-1.7-1.7a1.8 1.8 0 0 0-2.5 0L4 15.8V20zM13.8 6.2l4 4" />,
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20c.4-3.8 3.4-6 7.5-6s7.1 2.2 7.5 6" />
    </>
  ),
  userPlus: (
    <>
      <circle cx="10" cy="8" r="4" />
      <path d="M3 20c.4-3.8 3-6 7-6 1.4 0 2.6.3 3.7.8M19 8v6M16 11h6" />
    </>
  ),
  heart: <path d="M12 20.2s-7.3-4.4-9.2-8.7C1.3 8 3.4 4.8 6.9 4.8c2 0 3.7 1.1 5.1 2.9 1.4-1.8 3.1-2.9 5.1-2.9 3.5 0 5.6 3.2 4.1 6.7-1.9 4.3-9.2 8.7-9.2 8.7z" />,
  sprout: <path d="M12 21v-8.5M12 13.5c0-4-3.1-6.2-7.5-6.2 0 4.2 3.1 6.2 7.5 6.2zM12 11.3c0-3.2 2.6-5.3 6.8-5.3 0 3.4-2.6 5.3-6.8 5.3zM8.5 21h7" />,
  parent: (
    <>
      <circle cx="12" cy="13.5" r="3" />
      <path d="M6 21c.4-3.3 2.7-5.4 6-5.4s5.6 2.1 6 5.4M12 8.5V2.5M9 5.5l3-3 3 3" />
    </>
  ),
  focus: (
    <>
      <circle cx="12" cy="12" r="5.6" />
      <path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  fit: <path d="M8 3.5H5.5a2 2 0 0 0-2 2V8M16 3.5h2.5a2 2 0 0 1 2 2V8M8 20.5H5.5a2 2 0 0 1-2-2V16M16 20.5h2.5a2 2 0 0 0 2-2V16" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.4 9.1a2.7 2.7 0 1 1 3.9 2.4c-.8.4-1.2 1-1.2 1.9M12 16.9v.2" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="8.6" cy="9.4" r="1.6" />
      <path d="M4 17l4.6-4 3.5 3 2.6-2.2L20 18" />
    </>
  ),
  fileText: <path d="M6 3h8l4.5 4.5V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM14 3v5h4.5M8 12h8M8 16h5" />,
  code: <path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.6 5l-3.2 14" />,
  upload: <path d="M12 16V5M8 9l4-4 4 4M5 19.5h14" />,
  check: <path d="M5 12.6l4.4 4.4L19 6.8" />,
  alert: <path d="M12 3.2l9.4 16.6H2.6L12 3.2zM12 9.3v4.5M12 16.8v.2" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 7.8v.2" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2.5" />
      <path d="M16 8V6.5A2.5 2.5 0 0 0 13.5 4h-7A2.5 2.5 0 0 0 4 6.5v7A2.5 2.5 0 0 0 6.5 16H8" />
    </>
  ),
  folder: <path d="M3 7.5A2.5 2.5 0 0 1 5.5 5h3.8l2 2.2h7.2A2.5 2.5 0 0 1 21 9.7v7.8a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-10z" />,
  sparkles: <path d="M11 3l1.7 4.8L17.5 9.5l-4.8 1.7L11 16l-1.7-4.8L4.5 9.5l4.8-1.7L11 3zM18.5 14.5l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9.9-2.4z" />,
  refresh: <path d="M20 11.5A8.2 8.2 0 0 0 5.2 7M4 3.5V7.5h4M4 12.5A8.2 8.2 0 0 0 18.8 17M20 20.5v-4h-4" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="3" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  mapPin: (
    <>
      <path d="M12 21s7-5.4 7-11a7 7 0 1 0-14 0c0 5.6 7 11 7 11z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  save: <path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V3zM8 3v5h7V3M8 21v-7h8v7" />,
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  cloudCheck: <path d="M7.2 18.5h9.6a4.2 4.2 0 0 0 .8-8.3A6 6 0 0 0 6 11.2a3.7 3.7 0 0 0 1.2 7.3zM9 13.4l2.1 2.1 4-4.2" />,
};

interface IconProps {
  name: IconName;
  size?: number;
  strokeWidth?: number;
  className?: string;
  style?: CSSProperties;
  'aria-hidden'?: boolean;
}

export function Icon({ name, size = 20, strokeWidth = 1.8, className, style, ...rest }: IconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={style}
      aria-hidden={rest['aria-hidden'] ?? true}
      focusable="false"
    >
      {ICONS[name]}
    </svg>
  );
}
