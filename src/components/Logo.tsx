/**
 * Sustain mark — a single continuous line that enters flat, turns, and leaves flat:
 * an S drawn as a sustained signal. Point-symmetric, monoline, round caps. One colour.
 */
export function LogoMark({ size = 28, color = 'var(--brand)', tile = false }: { size?: number; color?: string; tile?: boolean }) {
  const path = 'M19.5 5.5H9.75A3.25 3.25 0 0 0 9.75 12H14.25A3.25 3.25 0 0 1 14.25 18.5H4.5';
  if (tile) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Sustain" role="img">
        <rect width="24" height="24" rx="6.5" fill={color} />
        <path d="M17.5 7.25H10A2.75 2.75 0 0 0 10 12.75H14A2.75 2.75 0 0 1 14 18.25H6.5" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" transform="translate(0 -0.75)" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-label="Sustain" role="img">
      <path d={path} fill="none" stroke={color} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Wordmark({ size = 17 }: { size?: number }) {
  return (
    <span className="row" style={{ gap: 8 }}>
      <LogoMark size={size + 7} />
      <span style={{ fontSize: size, fontWeight: 650, letterSpacing: '-0.03em' }}>sustain</span>
    </span>
  );
}
