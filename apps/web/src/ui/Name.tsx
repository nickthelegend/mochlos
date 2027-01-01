/** The name is the logo, drawn: seven letters of one stroke, and the bar of the H is a lever. */
export function Name({ height = 16, className = "" }: { height?: number; className?: string }) {
  return (
    <svg viewBox="0 0 139 20" height={height} width={(139 / 20) * height} fill="none" stroke="currentColor" strokeWidth="3.4" aria-hidden="true" className={className}>
      <path d="M1.7 20V3.2l8.3 10 8.3-10V20" strokeLinejoin="miter" />
      <circle cx="32.9" cy="10" r="8.3" />
      <path d="M62.1 15.4A8.3 8.3 0 1 1 62.1 4.6" />
      <path d="M69.3 0v20M83.3 0v20" />
      <path d="M69.3 12.6 83.3 7.4" stroke="var(--color-accent)" />
      <path d="M91.1 0v18.3h10" />
      <circle cx="110.4" cy="10" r="8.3" />
      <path d="M136.6 4.9c-.8-2.1-2.7-3.2-5.3-3.2-3.1 0-5.2 1.5-5.2 3.9 0 5.8 11.2 2.9 11.2 8.7 0 2.5-2.3 4-5.6 4-3 0-5.200-1.300-5.900-3.700" />
    </svg>
  );
}
