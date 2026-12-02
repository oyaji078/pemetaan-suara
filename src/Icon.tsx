import type { ReactNode } from "react"

export type IconName =
  | "activity"
  | "calendar"
  | "camera"
  | "check"
  | "chevron"
  | "compass"
  | "edit"
  | "filter"
  | "graduation"
  | "home"
  | "layers"
  | "logout"
  | "map" 
  | "menu"
  | "pin"
  | "plus"
  | "route"
  | "search"
  | "sparkles"
  | "upload"
  | "users"
  | "x"
  | "trash"
  | "settings"
  | "doc"
  | "history"
  | "image"
  | "paw"
  | "expand"

const paths: Record<IconName, ReactNode> = {
  activity: <path d="M3 12h4l2.2-6 4.4 12 2.2-6H21" />,
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M9 3v4M15 3v4" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l1.5-2h7L17 8h3v11H4V8Z" />
      <circle cx="12" cy="13.5" r="3.5" />
    </>
  ),
  check: <path d="m5 12 5 5 9-10" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4Z" />,
  home: (
    <>
      <path d="m3 11 9-8 9 8" />
      <path d="M5 10v10h14V10" />
    </>
  ),
  logout: <path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9" />,
  plus: <path d="M12 5v14M5 12h14" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3" />
      <path d="M3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M21 20c0-2.5-2-4.2-4.5-4.8" />
    </>
  ),
  chevron: <path d="m9 18 6-6-6-6" />,
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
    </>
  ),
  filter: <path d="M4 6h16M7 12h10M10 18h4" />,
  graduation: (
    <>
      <path d="m2 9 10-5 10 5-10 5L2 9Z" />
      <path d="M6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5M22 9v6" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3-9 5 9 5 9-5-9-5Z" />
      <path d="m3 12 9 5 9-5M3 16l9 5 9-5" />
    </>
  ),
  map: (
    <>
      <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z" />
      <path d="M9 3v15M15 6v15" />
    </>
  ),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  pin: (
    <>
      <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  route: (
    <>
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  sparkles: (
    <>
      <path d="m12 3 1.2 3.8L17 8l-3.8 1.2L12 13l-1.2-3.8L7 8l3.8-1.2L12 3Z" />
      <path d="m19 14 .7 2.3L22 17l-2.3.7L19 20l-.7-2.3L16 17l2.3-.7L19 14ZM5 14l.6 1.8 1.9.7-1.9.6L5 19l-.6-1.9-1.9-.6 1.9-.7L5 14Z" />
    </>
  ),
  upload: <path d="M12 16V4M7 9l5-5 5 5M4 20h16" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" />
    </>
  ),
  doc: (
    <>
      <path d="M6 3h8l4 4v14H6V3Z" />
      <path d="M14 3v4h4M9 12h6M9 16h6" />
    </>
  ),
  history: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5M12 7v5l3 2" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="m4 18 5-5 4 4 3-3 4 4" />
    </>
  ),
  paw: (
    <>
      <path d="M7.2 8.2c1.7-.4 3.2 1 3.1 3.1-.1 1.5-.8 2.5-1.4 3.5-.5.8-.5 1.7-.4 2.7.1 1.6-.5 2.8-1.8 3-1.5.2-2.6-.9-2.8-2.6-.2-1.4.3-2.7.2-4-.1-1.1-.7-2.1-.5-3.3.2-1.3 1.5-2.2 3.6-2.4Z" />
      <ellipse cx="4" cy="6.9" rx="1.15" ry="1.45" /><ellipse cx="6.5" cy="5.2" rx="1.2" ry="1.55" /><ellipse cx="9.2" cy="4.9" rx="1.1" ry="1.4" />
      <path d="M16.8 3.5c-1.7-.4-3.2 1-3.1 3.1.1 1.5.8 2.5 1.4 3.5.5.8.5 1.7.4 2.7-.1 1.6.5 2.8 1.8 3 1.5.2 2.6-.9 2.8-2.6.2-1.4-.3-2.7-.2-4 .1-1.1.7-2.1.5-3.3-.2-1.3-1.5-2.2-3.6-2.4Z" />
      <ellipse cx="20" cy="2.2" rx="1.15" ry="1.45" /><ellipse cx="17.5" cy="1.2" rx="1.2" ry="1.55" /><ellipse cx="14.8" cy="1.5" rx="1.1" ry="1.4" />
    </>
  ),
  expand: <path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5M3 8l5-5M16 3l5 5M21 16l-5 5M8 21l-5-5" />,
}

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={name === "paw" ? "currentColor" : "none"}
      stroke={name === "paw" ? "none" : "currentColor"}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  )
}
