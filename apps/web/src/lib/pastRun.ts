/**
 * One new wallet's whole walk through the app on Dec 22 2026, for the day testnet costs more than a wallet can pay.
 * Real transactions, and always labelled as past. The fees are in packages/sdk/test/unit/fixtures/visitor-walk.json.
 */
export const PAST_DAY = "Dec 22";
export const PAST_RUN = {
  buy: { say: "bought 3× XLM", tx: "9e97812dea240e8fcfcb7dc8c548e7f3f035a6158d3252e69362e6c1524ca029" },
  level: { say: "levelled a fund", tx: "e888d0b7c650e2ced4931613e3b0f27c8e883deee380cb7145da12ab75446673" },
  note: { say: "bought a note", tx: "3d8b5037e9f4ad77aa1177004c2331705843f7d74ae8fc3e89fea03a370974d4" },
  deposit: { say: "vault deposit", tx: "41da4f96256f83d2aaa4cab8aa89cd037cb1adc18a62af9c293e31de69e9349b" },
  withdraw: { say: "vault withdrawal", tx: "fd78dda8b5c0617cddb5abc0aef71a01e4b3b2d60d8676d3c5ca28b62d905d24" },
  redeem: { say: "redeemed 3× XLM", tx: "a8024c42129412505c74f9a32e64f31c0baee56ee8f1ef93478296efe78b9ee2" },
} as const;
export type PastStep = keyof typeof PAST_RUN;
