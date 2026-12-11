// Icons are plain SVG with a class per icon, so CSS can give each one its own small motion
// (sun turns, gear spins, moon tilts, book opens) when hovered or when its tab becomes active.
type P = { size?: number };
const base = (size = 24, name = '') => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
  className: `ic ic-${name}`,
});

export const IconMic = ({ size }: P) => (<svg {...base(size, 'mic')}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>);
export const IconStop = ({ size }: P) => (<svg {...base(size, 'stop')}><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /></svg>);
export const IconSend = ({ size }: P) => (<svg {...base(size, 'send')}><path d="M4 12h15M13 6l6 6-6 6" /></svg>);
export const IconSun = ({ size }: P) => (
  <svg {...base(size, 'sun')}><circle cx="12" cy="12" r="4" />
    <g className="rays"><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></g></svg>
);
export const IconWeek = ({ size }: P) => (<svg {...base(size, 'week')}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path className="tick" d="M8 15l2.5 2.5L16 13" /></svg>);
export const IconMe = ({ size }: P) => (<svg {...base(size, 'me')}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>);
export const IconCheck = ({ size = 18 }: P) => (<svg {...base(size, 'check')} strokeWidth={3}><path className="draw" d="M5 12.5l4.5 4.5L19 7.5" /></svg>);
export const IconLeft = ({ size }: P) => (<svg {...base(size, 'left')}><path d="M15 6l-6 6 6 6" /></svg>);
export const IconRight = ({ size }: P) => (<svg {...base(size, 'right')}><path d="M9 6l6 6-6 6" /></svg>);
export const IconUp = ({ size = 18 }: P) => (<svg {...base(size, 'up')}><path d="M6 15l6-6 6 6" /></svg>);
export const IconDown = ({ size = 18 }: P) => (<svg {...base(size, 'down')}><path d="M6 9l6 6 6-6" /></svg>);
export const IconX = ({ size }: P) => (<svg {...base(size, 'x')}><path d="M6 6l12 12M18 6L6 18" /></svg>);
export const IconPlus = ({ size }: P) => (<svg {...base(size, 'plus')}><path d="M12 5v14M5 12h14" /></svg>);
export const IconMoon = ({ size }: P) => (<svg {...base(size, 'moon')}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /><path className="star" d="M17 4v2M16 5h2" /></svg>);
export const IconBook = ({ size }: P) => (<svg {...base(size, 'book')}><path d="M12 6c-2-1.5-5-2-8-1.5V19c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5C17 4 14 4.5 12 6z" /><path className="page" d="M12 6v14.5" /></svg>);
export const IconGear = ({ size }: P) => (
  <svg {...base(size, 'gear')}><g className="cog"><circle cx="12" cy="12" r="3" /><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" /><circle cx="12" cy="12" r="6.5" /></g></svg>
);
export const IconUsers = ({ size }: P) => (<svg {...base(size, 'users')}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5" /><path className="second" d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .6 3.2 2.2 3.5 5" /></svg>);
export const IconPhone = ({ size = 18 }: P) => (<svg {...base(size, 'phone')}><rect x="6" y="2" width="12" height="20" rx="3" /><path className="arrow" d="M12 7v7M9 11l3 3 3-3" /></svg>);
export const IconSpark = ({ size = 18 }: P) => (<svg {...base(size, 'spark')}><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" /></svg>);

/**
 * Jarvis logo: a neon hexagon (the "core") around a "J", with a cyan power dot.
 * `animate` draws the hexagon, then the J, then pops the dot.
 */
export function Logo({ size = 40, animate = false, className = '' }: { size?: number; animate?: boolean; className?: string }) {
  return (
    <svg className={`logo ${animate ? 'logo-draw' : ''} ${className}`} width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Jarvis">
      <rect width="64" height="64" rx="16" fill="#110A22" />
      <path className="seg s1" d="M32 10 L51 21 V43 L32 54 L13 43 V21 Z" stroke="#FF2BD6" strokeWidth="3.5" strokeLinejoin="round" pathLength={1} />
      <path className="seg s2" d="M36 22 V36 A6.5 6.5 0 0 1 23 36" stroke="#F6EBFF" strokeWidth="5" strokeLinecap="round" pathLength={1} />
      <circle className="now" cx="36" cy="22" r="3.2" fill="#22E3F5" />
    </svg>
  );
}

export const Mark = ({ className = 'mark' }: { className?: string }) => <Logo size={56} className={className} />;
