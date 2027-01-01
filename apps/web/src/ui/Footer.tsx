/** The foot of every page but the desk. */
import { Link } from "react-router-dom";
import { Name } from "./Name";
import { WRAP } from "./Page";

const LINKS = [
  ["/trade", "Trade"],
  ["/earn", "Earn"],
  ["/funds", "3x tokens"],
  ["/notes", "Notes"],
  ["/docs", "Docs"],
  ["/prices", "Prices"],
  ["/keeper", "Keeper"],
  ["/cheat", "Try to cheat"],
];
export function Footer() {
  return (
    <footer className="ui mt-16 border-t border-line">
      <div className={`${WRAP} flex flex-wrap items-center gap-x-7 gap-y-3 py-8 text-[14px] text-t3`}>
        <Link to="/" aria-label="Mochlos home" className="mr-3 text-t2">
          <Name height={13} />
        </Link>
        {LINKS.map(([to, label]) => (
          <Link key={to} to={to} className="hover:text-t1 max-lg:min-h-11 max-lg:leading-[44px]">
            {label}
          </Link>
        ))}
        <span className="ml-auto max-lg:ml-0">Test money on Stellar testnet</span>
      </div>
    </footer>
  );
}
