/** A page with nothing to show: one large render, one line, one way on. */
import { BtnLink } from "../motion/kit";

export function Lost({ title, tag, to, action, art = "/art/more/lost-pivot.webp" }: { title: string; tag?: string; to: string; action: string; art?: string }) {
  return (
    <div className="wrap lost">
      <img src={art} alt="" decoding="async" />
      <div>
        <h1 tabIndex={-1}>{title}</h1>
        {tag && <p>{tag}</p>}
        <BtnLink to={to} className="btn btn-primary btn-lg">
          {action}
        </BtnLink>
      </div>
    </div>
  );
}
