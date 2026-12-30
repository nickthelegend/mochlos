/**
 * Try to cheat: seven things the Trade contract must refuse, tried for real. Each press sends one testnet transaction from an account
 * made in this tab for it. What stands on the lever afterwards is what the ledger answered, whatever that is.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { CHEATS, NobodyThere, type Answer, type Cheat as Way } from "@mochlos/sdk";
import { useLive } from "../lib/store";
import { useStranger } from "../lib/stranger";
import { Btn } from "../motion/kit";
import { CheatStage, someTrade } from "../ui/CheatStage";
import { IconArrow, IconCheck } from "../ui/icons";
import { TxLink } from "../ui/primitives";

const WAYS: Record<Way, string> = {
  old: "Use an old price",
  one: "Bring one reporter",
  forged: "Forge a price",
  split: "Say the price split",
  healthy: "Liquidate a healthy trade",
  theirs: "Close somebody's trade",
  leverage: "Take 50×",
};

export default function Cheat() {
  const [at, setAt] = useState<Way>("old");
  const [answers, setAnswers] = useState<Partial<Record<Way, Answer>>>({});
  const me = useStranger();
  const found = useLive("cheat-target", someTrade, 60_000);

  const answer = answers[at];
  const left = CHEATS.filter((c) => !answers[c]);
  // the chosen one, or the next that wasn't tried; after the last one it starts again
  const next = !answer ? at : (left.find((c) => CHEATS.indexOf(c) > CHEATS.indexOf(at)) ?? left[0]);
  const go = async () => {
    const way = next ?? CHEATS[0];
    if (!next) setAnswers({});
    setAt(way);
    const got = await me.attempt(way);
    if (got) setAnswers((a) => ({ ...a, [way]: got }));
  };
  const pick = (c: Way) => {
    setAt(c);
    me.clear();
  };

  return (
    <div className="page wrap cheat">
      <div className="cheat-say">
        <h1 tabIndex={-1}>Try to cheat.</h1>
        <ul className="cheat-ways" role="radiogroup" aria-label="Ways to cheat">
          {CHEATS.map((c) => {
            const a = answers[c];
            return (
              <li key={c} className={`${c === at ? "on" : ""} ${a ? (a.refused ? "done" : "broke") : ""}`}>
                <button type="button" role="radio" aria-checked={c === at} disabled={!!me.busy} onClick={() => pick(c)}>
                  <i>{a?.refused && <IconCheck size={16} />}</i>
                  {WAYS[c]}
                </button>
                {a && <TxLink hash={a.hash}>{a.refused ? "Refused" : "Went through"}</TxLink>}
              </li>
            );
          })}
        </ul>
        <Btn type="button" className="btn btn-primary btn-lg" onClick={() => void go()} disabled={!!me.busy}>
          {me.busy ?? (!next ? "Start again" : answer ? "Try the next" : "Try it")}
          {!me.busy && <IconArrow size={20} />}
        </Btn>
        {me.error && (
          <p className="error-line" role="alert">
            {me.error}
          </p>
        )}
      </div>
      <CheatStage way={at} busy={!!me.busy} answer={answer} trade={answer?.target ?? found.data ?? undefined} nobody={(me.nobody || found.error instanceof NobodyThere) && at !== "leverage"} />
      <p className="cheat-not">
        <strong>It can't stop us.</strong> We sign all three prices ourselves.{" "}
        <Link to="/docs#cheat" className="text-link">
          Read why <IconArrow size={18} />
        </Link>
      </p>
    </div>
  );
}
