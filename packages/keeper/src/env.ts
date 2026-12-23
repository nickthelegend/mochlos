import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { Keypair } from "@stellar/stellar-sdk";
import { friendbot, keypairSigner, TESTNET, type Signer } from "@mochlos/sdk";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const read = (file: string) => (existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {});
const ENV = read(resolve(REPO, ".env"));

/** One line of .env.example: the real environment variable, else what <repo>/.env says. Empty counts as not set. */
export const setting = (name: string): string | undefined => process.env[name] || ENV[name] || undefined;

/** A setting that is a whole number, from `least` to `most`. */
export function numberSetting(name: string, usual: number, least: number, most = Number.MAX_SAFE_INTEGER): number {
  const n = Number(setting(name) ?? usual);
  if (Number.isInteger(n) && n >= least && n <= most) return n;
  console.error(`${name} has to be a whole number${most < Number.MAX_SAFE_INTEGER ? ` from ${least} to ${most}` : ""}. Look in .env and in your environment.`);
  process.exit(1);
}

/**
 * Loads ANTHROPIC_API_KEY without ever printing it: the setting, or the same name in the file that MOCHLOS_ENV_FILE names.
 * Returns null when no key is found; callers show "Setup required".
 */
export function loadAnthropicKey(): string | null {
  const other = setting("MOCHLOS_ENV_FILE");
  return setting("ANTHROPIC_API_KEY") || (other && read(resolve(REPO, other.replace(/^~(?=\/)/, homedir()))).ANTHROPIC_API_KEY) || null;
}

/**
 * The keeper's testnet key: MOCHLOS_KEEPER_SECRET, or a key kept in
 * <repo>/.keeper/keeper.secret (gitignored), created and friendbot-funded on
 * first use. Anyone can run a keeper: every keeper call is permissionless.
 */
export async function keeperKey() {
  let secret = setting("MOCHLOS_KEEPER_SECRET");
  const file = resolve(REPO, ".keeper/keeper.secret");
  if (!secret && existsSync(file)) secret = readFileSync(file, "utf8").trim();
  const kp = secret ? Keypair.fromSecret(secret) : Keypair.random();
  if (!secret) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, kp.secret() + "\n", { mode: 0o600 });
  }
  // ours is new, or friendbot failed the first time, or testnet was reset
  if (!setting("MOCHLOS_KEEPER_SECRET") && (await fetch(`${TESTNET.horizonUrl}/accounts/${kp.publicKey()}`)).status === 404) await friendbot(TESTNET, kp.publicKey());
  const signer: Signer = keypairSigner(kp, TESTNET.passphrase);
  signer.onTopUp = (busy) => busy && console.log("getting more test XLM for the keeper");
  return { kp, address: kp.publicKey(), signer };
}
