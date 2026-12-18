import { StateCard } from "../ui/StateCard";
import { BtnLink } from "../motion/kit";

export default function NotFound() {
  return (
    <div className="page wrap">
      <h1 className="sr-only" tabIndex={-1}>
        Page not found
      </h1>
      <StateCard kind="empty" title="Nothing at this address" art="/art/more/lost-pivot.webp" action={<BtnLink to="/" className="btn btn-ghost btn-sm">Back to Mochlos</BtnLink>}>
        The page you asked for isn't part of Mochlos. The funds, notes, vault and keeper are in the menu.
      </StateCard>
    </div>
  );
}
