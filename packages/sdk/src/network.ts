import { Networks } from "@stellar/stellar-sdk";
import { TESTNET_DEPLOYMENT } from "./deployment.js";

export interface MochlosNetwork {
  name: "testnet";
  passphrase: string;
  rpcUrl: string;
  horizonUrl: string;
  friendbot: string;
  explorer: string;
  /** Any funded account; used as the source of read-only simulations. */
  readAccount: string;
  d: typeof TESTNET_DEPLOYMENT;
}

export const TESTNET: MochlosNetwork = {
  name: "testnet",
  passphrase: Networks.TESTNET,
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
  friendbot: "https://friendbot.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
  readAccount: TESTNET_DEPLOYMENT.admin,
  d: TESTNET_DEPLOYMENT,
};

/** Reflector feeds on testnet (USD base, 14 decimals, 300 s resolution). */
export const REFLECTOR = {
  external: "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63",
  fx: "CCSSOHTBL3LEWUCBBEB5NJFC2OKFRC74OWEIJIZLRJBGAAU4VMU5NV4W",
} as const;

export const txUrl = (net: MochlosNetwork, hash: string) => `${net.explorer}/tx/${hash}`;
export const contractUrl = (net: MochlosNetwork, id: string) => `${net.explorer}/contract/${id}`;
export const accountUrl = (net: MochlosNetwork, id: string) => `${net.explorer}/account/${id}`;
