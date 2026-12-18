const paths = {
  calendar:
    'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM3 10h18M8 3v4m8-4v4M7.5 14h1m3 0h1m3 0h1m-9 3.5h1m3 0h1',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2',
  left: 'm14.5 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  back: 'M20 12H4m7-7-7 7 7 7',
  check: 'm5 12 4 4L19 6',
  close: 'M6 6l12 12M6 18 18 6',
  add: 'M12 4v16M4 12h16',
  lock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  unlock: 'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM8 10V7a4 4 0 0 1 7.8-1.2M12 14v3',
  guests:
    'M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM3 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1m0-16a4 4 0 0 1 0 8m2 3a5 5 0 0 1 2 4v1',
  hall: 'M2 21h20M4 21V10a8 8 0 0 1 16 0v11M8 21V10a4 4 0 1 1 8 0v11M4 11h4m8 0h4M12 6V2',
  tent: 'M3 11 5 4h14l2 7a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0Zm6 0 1-7m5 7-1-7M5 14v6h14v-6',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  copy: 'M10 9h9q2 0 2 2v8q0 2-2 2h-9q-2 0-2-2v-8q0-2 2-2ZM4 15q-1-1-1-2V5q0-2 2-2h8q2 0 2 2',
  edit: 'M16 4 4 16l-1 5 5-1L20 8q2-2 0-4t-4 0ZM14 6l4 4',
  trash: 'M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15m-8 4v7m4-7v7',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 8v.1m0 3.9v4',
  pause: 'M8 5v14m8-14v14',
  play: 'M6 4v16l13-8Z',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
};

export default function Glyph({ name, size = 20 }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
