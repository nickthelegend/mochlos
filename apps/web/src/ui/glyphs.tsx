/** The line icons of the terminal: 24 px grid, 1.6 px strokes. */
import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number };
const base = (size = 16): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
});

export const Chevron = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="m7 10 5 5 5-5" />
  </svg>
);
export const Caret = ({ size = 10, ...p }: P) => (
  <svg width={size} height={size} viewBox="0 0 10 10" aria-hidden {...p}>
    <path d="M1.5 3.2h7L5 7.2z" fill="currentColor" />
  </svg>
);
export const Star = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="m12 3.8 2.5 5.1 5.6.8-4 3.9.9 5.6-5-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z" />
  </svg>
);
export const Candles = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M7 3.5v17M17 3.5v17" />
    <rect x="4.5" y="7" width="5" height="9" rx="1" />
    <rect x="14.5" y="9" width="5" height="6" rx="1" />
  </svg>
);
export const Menu = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </svg>
);
export const Close = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="m6 6 12 12M18 6 6 18" />
  </svg>
);
export const Keyboard = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="3" y="6.5" width="18" height="11" rx="2" />
    <path d="M7 10.5h.01M10.5 10.5h.01M14 10.5h.01M17 10.5h.01M8 14h8" strokeWidth="1.9" />
  </svg>
);
export const External = ({ size = 12, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M14 5h5v5M19 5l-8 8M17 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4" />
  </svg>
);
export const Plus = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const Search = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="11" cy="11" r="6" />
    <path d="m20 20-4.5-4.5" />
  </svg>
);
export const Receipt = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2z" />
    <path d="M9 8.5h6M9 12h6" />
  </svg>
);
export const Clock = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5V12l3 2" />
  </svg>
);
export const Home = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <path d="M4 11 12 4l8 7v8.5H4z" />
    <path d="M10 19.5v-5h4v5" />
  </svg>
);
export const Wallet = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="3.5" y="6" width="17" height="13" rx="2.5" />
    <path d="M16 12.5h.01M3.5 9.5h17" strokeWidth="1.8" />
  </svg>
);
export const Coins = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <ellipse cx="12" cy="6.5" rx="7" ry="3" />
    <path d="M5 6.5v5.5c0 1.66 3.13 3 7 3s7-1.34 7-3V6.5M5 12v5.5c0 1.66 3.13 3 7 3s7-1.34 7-3V12" />
  </svg>
);
export const Copy = ({ size, ...p }: P) => (
  <svg {...base(size)} {...p}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
  </svg>
);
