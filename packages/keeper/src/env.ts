import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { friendbot, keypairSigner, TESTNET } from "@mochlos/sdk";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/**
 * Loads ANTHROPIC_API_KEY without ever printing it.
 * Order: process env -> ~/.config/grokbot/anthropic.env -> <repo>/.env.
 * Returns null when no key is found; callers show "Setup required".
 */
export function loadAnthropicKey(): string | null {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  for (const file of [resolve(homedir(), ".config/grokbot/anthropic.env"), resolve(REPO, ".env")]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const m = /^\s*(?:export\s+)?ANTHROPIC_API_KEY\s*=\s*"?([^"\s]+)"?\s*$/.exec(line);
      if (m) return m[1];
    }
  }
  return null;
}

/**
 * The keeper's testnet key: MOCHLOS_KEEPER_SECRET, or a key kept in
 * <repo>/.keeper/keeper.secret (gitignored), created and friendbot-funded on
 * first use. Anyone can run a keeper: every keeper call is permissionless.
 */
export async function keeperKey() {
  let secret = process.env.MOCHLOS_KEEPER_SECRET;
  const file = resolve(REPO, ".keeper/keeper.secret");
  if (!secret && existsSync(file)) secret = readFileSync(file, "utf8").trim();
  let kp: Keypair;
  if (secret) kp = Keypair.fromSecret(secret);
  else {
    kp = Keypair.random();
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, kp.secret() + "\n", { mode: 0o600 });
    await friendbot(TESTNET, kp.publicKey());
  }
  return { kp, address: kp.publicKey(), signer: keypairSigner(kp, TESTNET.passphrase) };
}
