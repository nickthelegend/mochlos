/** The testnet burner: a keypair that lives in this browser's localStorage and nowhere else. */
import { Keypair } from "@stellar/stellar-sdk";

export const BURNER_ID = "burner";
const KEY = "mochlos:testnet-burner";

export function burnerKeypair(create: boolean): Keypair | null {
  const saved = localStorage.getItem(KEY);
  if (saved) return Keypair.fromSecret(saved);
  if (!create) return null;
  const kp = Keypair.random();
  localStorage.setItem(KEY, kp.secret());
  return kp;
}

export const forgetBurnerKey = () => localStorage.removeItem(KEY);
