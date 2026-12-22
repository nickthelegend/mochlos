import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair } from "@stellar/stellar-sdk";
import { friendbot, keypairSigner, TESTNET, type Signer } from "@mochlos/sdk";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

function readVar(file: string, name: string): string | null {
  if (!existsSync(file)) return null;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const m = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*"?([^"\\n]+?)"?\\s*$`).exec(line);
    if (m) return m[1];
  }
  return null;
}

/**
 * Loads ANTHROPIC_API_KEY without ever printing it.
 * Order: process env -> <repo>/.env -> the file named by MOCHLOS_ENV_FILE.
 * Returns null when no key is found; callers show "Setup required".
 */
export function loadAnthropicKey(): string | null {
  const env = resolve(REPO, ".env");
  const extra = process.env.MOCHLOS_ENV_FILE ?? readVar(env, "MOCHLOS_ENV_FILE");
  return (
    process.env.ANTHROPIC_API_KEY ||
    readVar(env, "ANTHROPIC_API_KEY") ||
    (extra ? readVar(resolve(extra.replace(/^~(?=\/)/, homedir())), "ANTHROPIC_API_KEY") : null)
  );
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
  const signer: Signer = keypairSigner(kp, TESTNET.passphrase);
  signer.onTopUp = (busy) => busy && console.log("getting more test XLM for the keeper");
  return { kp, address: kp.publicKey(), signer };
}
