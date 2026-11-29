// Íconos de la interfaz (reproductor y menú del administrador), dibujados en SVG para no depender de la tipografía.
const PATHS = {
  play: <path d="M7 4.5v15l12.5-7.5z" fill="currentColor" />,
  pause: <><rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" /><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" /></>,
  stop: <rect x="5.5" y="5.5" width="13" height="13" rx="2" fill="currentColor" />,
  back: <path d="M11 6 5 12l6 6M19 6l-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />,
  forward: <path d="m13 6 6 6-6 6M5 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />,
  catalog: <path d="M4 5h16M4 12h16M4 19h16M8 3v18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />,
  chart: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />,
  logout: <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />,
  download: <path d="M12 4v11m-5-5 5 5 5-5M5 20h14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />,
  plus: <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />,
}

export default function Icon({ name, size = '1em' }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" style={{ flex: 'none' }}>
      {PATHS[name]}
    </svg>
  )
}
