/** The frame of the pages beside the terminal: one width, big panels, one big number. */
import type { ReactNode } from "react";

export const WRAP = "mx-auto w-full max-w-[1240px] px-6 max-lg:px-4";
export const PANEL = "rounded-[20px] bg-panel";
export const Page = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className={`ui ${WRAP} pt-8 max-lg:pt-4`}>
    <h1 className="sr-only" tabIndex={-1}>
      {title}
    </h1>
    {children}
  </div>
);
export const Big = ({ children, tone = "text-t1" }: { children: ReactNode; tone?: string }) => <div className={`num text-[72px] font-medium leading-[76px] tracking-[-0.03em] max-lg:text-[48px] max-lg:leading-[52px] ${tone}`}>{children}</div>;
export const Stat = ({ k, v, sub }: { k: ReactNode; v: ReactNode; sub?: ReactNode }) => (
  <div>
    <dt className="text-[14px] leading-5 text-t3">{k}</dt>
    <dd className="num text-[22px] font-medium leading-8 text-t1">{v}</dd>
    {sub ? <dd className="text-[13px] leading-[18px] text-t3">{sub}</dd> : null}
  </div>
);
export const Head = ({ children, more }: { children: ReactNode; more?: ReactNode }) => (
  <div className="flex min-h-14 items-center justify-between gap-4 border-b border-line px-6 max-lg:px-4">
    <h2 className="text-[17px] font-medium">{children}</h2>
    {more}
  </div>
);
