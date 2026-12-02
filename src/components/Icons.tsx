import React from 'react'

type IconProps = { size?: number; className?: string; strokeWidth?: number; style?: React.CSSProperties }

const base = (props: IconProps, children: React.ReactNode, viewBox = '0 0 24 24'): React.ReactElement => (
  <svg
    width={props.size ?? 16}
    height={props.size ?? 16}
    viewBox={viewBox}
    fill="none"
    stroke="currentColor"
    strokeWidth={props.strokeWidth ?? 1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={props.className}
    style={props.style}
    aria-hidden="true"
  >
    {children}
  </svg>
)

export const Icon = {
  container: (p: IconProps) =>
    base(p, <>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M9 21V9" />
    </>),
  title: (p: IconProps) =>
    base(p, <>
      <path d="M4 7V4h16v3" />
      <path d="M12 4v16" />
      <path d="M8 20h8" />
    </>),
  paragraph: (p: IconProps) =>
    base(p, <>
      <path d="M4 6h16M4 12h16M4 18h10" />
    </>),
  diagnosis: (p: IconProps) =>
    base(p, <>
      <path d="M12 21s-7-4.6-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 5.4-7 10-7 10z" />
      <path d="M9 11h2l1-2 1.5 3 1-1H16" />
    </>),
  table: (p: IconProps) =>
    base(p, <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M3 14h18M9 4v16M15 4v16" />
    </>),
  image: (p: IconProps) =>
    base(p, <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.5" />
      <path d="M21 16l-5-5L5 20" />
    </>),
  signature: (p: IconProps) =>
    base(p, <>
      <path d="M3 17c2-1 3-6 5-6s2 5 4 5 3-9 5-9 2 6 4 7" />
      <path d="M3 21h18" />
    </>),
  plus: (p: IconProps) => base(p, <path d="M12 5v14M5 12h14" />),
  copy: (p: IconProps) =>
    base(p, <>
      <rect x="9" y="9" width="12" height="12" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>),
  paste: (p: IconProps) =>
    base(p, <>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    </>),
  trash: (p: IconProps) =>
    base(p, <>
      <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6M14 11v6" />
    </>),
  up: (p: IconProps) => base(p, <path d="M12 19V5M5 12l7-7 7 7" />),
  down: (p: IconProps) => base(p, <path d="M12 5v14M19 12l-7 7-7-7" />),
  lock: (p: IconProps) =>
    base(p, <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>),
  unlock: (p: IconProps) =>
    base(p, <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 7.5-2" />
    </>),
  eye: (p: IconProps) =>
    base(p, <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </>),
  edit: (p: IconProps) =>
    base(p, <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </>),
  download: (p: IconProps) =>
    base(p, <>
      <path d="M12 3v12" />
      <path d="M7 10l5 5 5-5" />
      <path d="M4 21h16" />
    </>),
  tree: (p: IconProps) =>
    base(p, <>
      <path d="M3 6h6M3 12h6M3 18h6" />
      <path d="M12 6h9M12 12h9M12 18h9" />
    </>),
  blocks: (p: IconProps) =>
    base(p, <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>),
  chevronRight: (p: IconProps) => base(p, <path d="M9 6l6 6-6 6" />),
  chevronDown: (p: IconProps) => base(p, <path d="M6 9l6 6 6-6" />),
  check: (p: IconProps) => base(p, <path d="M20 6L9 17l-5-5" />),
  x: (p: IconProps) => base(p, <path d="M18 6L6 18M6 6l12 12" />),
  undo: (p: IconProps) =>
    base(p, <>
      <path d="M3 7v6h6" />
      <path d="M3 13a9 9 0 1 1 3 7" />
    </>),
  redo: (p: IconProps) =>
    base(p, <>
      <path d="M21 7v6h-6" />
      <path d="M21 13a9 9 0 1 0-3 7" />
    </>),
  publish: (p: IconProps) =>
    base(p, <>
      <path d="M12 19V5" />
      <path d="M5 12l7-7 7 7" />
      <path d="M5 21h14" />
    </>),
  draft: (p: IconProps) =>
    base(p, <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </>),
  user: (p: IconProps) =>
    base(p, <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" />
    </>),
  stethoscope: (p: IconProps) =>
    base(p, <>
      <path d="M4 3v5a4 4 0 0 0 8 0V3" />
      <path d="M8 12v2a5 5 0 0 0 10 0v-2" />
      <circle cx="18" cy="10" r="2" />
    </>),
  settings: (p: IconProps) =>
    base(p, <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" />
    </>),
  link: (p: IconProps) =>
    base(p, <>
      <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.5 1.5" />
      <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.5-1.5" />
    </>),
  filter: (p: IconProps) => base(p, <path d="M3 5h18l-7 8v6l-4-2v-4z" />),
  refresh: (p: IconProps) =>
    base(p, <>
      <path d="M21 12a9 9 0 1 1-2.6-6.4" />
      <path d="M21 3v6h-6" />
    </>),
  file: (p: IconProps) =>
    base(p, <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
    </>),
  code: (p: IconProps) => base(p, <path d="M8 6l-6 6 6 6M16 6l6 6-6 6" />),
  clipboard: (p: IconProps) =>
    base(p, <>
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M16 4h2a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
      <path d="M9 12h6M9 16h4" />
    </>),
  spark: (p: IconProps) =>
    base(p, <>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
      <path d="M19 15l.8 2.2L22 18l-2.2 .8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </>),
  search: (p: IconProps) =>
    base(p, <>
      <circle cx="11" cy="11" r="7" />
      <path d="M21 21l-4.3-4.3" />
    </>),
  dots: (p: IconProps) =>
    base(p, <>
      <circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </>),
  print: (p: IconProps) =>
    base(p, <>
      <path d="M6 9V3h12v6" />
      <rect x="3" y="9" width="18" height="8" rx="2" />
      <path d="M6 14h12v7H6z" />
    </>),
  arrowLeft: (p: IconProps) => base(p, <path d="M19 12H5M12 19l-7-7 7-7" />),
  external: (p: IconProps) =>
    base(p, <>
      <path d="M15 3h6v6" />
      <path d="M10 14L21 3" />
      <path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
    </>),
  grip: (p: IconProps) =>
    base(p, <>
      <circle cx="9" cy="6" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="15" cy="6" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="9" cy="18" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="15" cy="18" r="1.5" fill="currentColor" stroke="none" />
    </>),
}

export type IconName = keyof typeof Icon
