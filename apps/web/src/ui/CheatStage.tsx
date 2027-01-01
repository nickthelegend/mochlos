/** Where an attempt to cheat is shown: the trade it goes for on its lever, and what the ledger said standing on the beam. */
import { Link } from "react-router-dom";
import { somebodys, Trade, type Answer, type Cheat as Way, type TradePosition } from "@mochlos/sdk";
import { NET } from "../lib/chain";
import { n7, usd } from "../lib/format";
import { useSize } from "../lib/motion";
import { TICKS } from "../lib/ticks";
import { AnimatePresence, Enter, motion, SPRING } from "../motion/kit";
import { IconArrow } from "./icons";
import { Lever, STAND } from "./Lever";
import { money } from "./Readings";

/** What "100 times" asks for: 10 USDC, a hundred times over. */
const GREED = { stake: 10, lev: 100 };

/** Whose trade it is about, before anything is sent. null: the reporters have no price now. */
export async function someTrade() {
  const tick = await TICKS.latest();
  return tick ? somebodys(await Trade.connect(NET), tick) : null;
}

/** An attempt lifts the stake's end; what the ledger said comes to stand on the beam. */
export function CheatStage({ way, busy, answer, trade, nobody }: { way: Way; busy: boolean; answer?: Answer; trade?: TradePosition; nobody: boolean }) {
  const [ref, { w }] = useSize<HTMLDivElement>();
  const phone = w < 560;
  const h = phone ? 214 : Math.min(600, w * 0.74);
  const s = phone ? 0.2 : Math.min(0.46, w * 0.00058);
  const span = w - 292 * s, long = span * 0.6, short = span * 0.4;
  const y = phone ? 98 : Math.round(h * 0.56);
  const floor = phone ? y + 80 : h - 34;
  /** Half the stand's foot: the reason stands beside it. */
  const foot = ((floor - y) * STAND.x) / (STAND.foot - STAND.y);
  const mine = way === "leverage";
  const lev = mine ? GREED.lev : trade ? Math.round(trade.leverage / 100) : 2;
  const stake = mine ? GREED.stake : trade && n7(trade.stake), size = mine ? GREED.stake * GREED.lev : trade && n7(trade.size);
  const ticker = mine ? "SPY" : trade?.ticker;
  const word = busy || nobody ? "" : !answer ? (mine ? "Take it all." : "Take it.") : answer.refused ? "Refused." : "It worked.";
  const reason = answer && (answer.refused ? (answer.why?.says ?? "Testnet doesn't say why.") : "That is our mistake.");
  const code = answer?.why && (answer.why.code ? `${answer.why.name} #${answer.why.code}` : answer.why.name);
  return (
    <div className={`cheat-stage ${busy || !answer ? "" : answer.refused ? "is-said" : "is-broke"}`} ref={ref} style={{ height: h }} aria-live="polite">
      {w > 0 && (
        <Lever
          value={lev}
          max={mine ? GREED.lev : Math.max(20, lev)}
          width={w}
          height={floor}
          scale={s}
          x={146 * s + long}
          y={y}
          long={long}
          short={short}
          tilt={[0, 0]}
          angle={busy ? 7 : 0}
          cord={0}
          knob={0}
          tower={y - 64 * s - (phone ? 34 : 60)}
          mine={
            stake !== undefined && (
              <>
                <b className="num">{usd(stake, 0)}</b> {!phone && (mine ? "yours" : "theirs")}
              </>
            )
          }
          held={
            size !== undefined && (
              <>
                <b className="num">{money(size)}</b> {!phone && ticker}
              </>
            )
          }
          say=""
        >
          <AnimatePresence>
            {word && (
              <motion.span
                key={word + way}
                className="cheat-word"
                style={{ left: 176 * s, bottom: 40 * s, rotate: -1.15, fontSize: phone ? 38 : Math.min(92, (long - 372 * s) / 3.75) }}
                initial={{ y: -40, opacity: 0 }}
                animate={{ y: 0, opacity: 1, transition: SPRING }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
              >
                {word}
              </motion.span>
            )}
          </AnimatePresence>
        </Lever>
      )}
      <div className="cheat-why" style={{ top: y + 56 * s + (phone ? 8 : 26), maxWidth: long + 146 * s - foot - 16 }}>
        {nobody ? (
          <>
            <b>Nobody has a trade open.</b>
            <Link to="/trade/SPY" className="text-link">
              Open one <IconArrow size={18} />
            </Link>
          </>
        ) : (
          !busy &&
          reason && (
            <Enter key={answer!.hash}>
              <b>{reason}</b>
              {code && <span className="num">{code}</span>}
            </Enter>
          )
        )}
      </div>
    </div>
  );
}
