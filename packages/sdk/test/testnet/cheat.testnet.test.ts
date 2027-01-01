/** What /cheat shows, on the live contract: seven attempts from a stranger's account, each refused in its ledger for its own reason. */
import { beforeAll, expect, it } from "vitest";
import { Cheater, TESTNET, Ticks, type Cheat } from "../../src/index.js";
import { horizonTx, record } from "./helpers.js";

let stranger: Cheater;
beforeAll(async () => {
  stranger = await Cheater.start(TESTNET, new Ticks(TESTNET.d.ticks));
}, 60_000);

const EXPECTED: [Cheat, string, string, number?][] = [
  ["old", "prices from five minutes ago", "NotFresh", 15],
  ["one", "prices only one reporter signed", "NoPrice", 19],
  ["forged", "a made-up crash in the reporters' names", "Crypto, InvalidInput"],
  ["split", "a false ten-for-one split", "Crypto, InvalidInput"],
  ["healthy", "liquidating a healthy position", "NotReached", 20],
  ["theirs", "closing somebody else's position", "Auth, InvalidAction"],
  ["leverage", "SPY at 100x", "BadLeverage", 4],
];

it.each(EXPECTED)("%s: %s", async (cheat, what, name, code) => {
  const a = await stranger.attempt(cheat);
  record(`${what}, refused on purpose: ${name}`, a.hash);
  expect(a).toMatchObject({ refused: true, why: { name, ...(code && { code }) } });
  if (cheat !== "leverage") expect(a.untouched).toBe(true);
  // Horizon, which had no part in it, says so too
  expect((await horizonTx(a.hash)).successful).toBe(false);
});
