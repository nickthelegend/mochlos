/** A page with nothing to show: what happened, the one useful next step, and one large render. */
import type { ReactNode } from "react";
import { BtnLink } from "../motion/kit";

export function Lost({ title, tag, children, to, action, art = "/art/more/lost-pivot.webp" }: { title: string; tag?: string; children: ReactNode; to: string; action: string; art?: string }) {
  return (
    <div className="page wrap lost">
      <div>
        {tag && <span className="state-tag tag-setup">{tag}</span>}
        <h1 tabIndex={-1}>{title}</h1>
        <p className="lede">{children}</p>
        <BtnLink to={to} className="btn btn-primary btn-lg">
          {action}
        </BtnLink>
      </div>
      <img src={art} alt="" decoding="async" />
    </div>
  );
}
