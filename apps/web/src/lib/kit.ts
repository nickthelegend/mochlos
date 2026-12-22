/**
 * Stellar Wallets Kit is the only wallet path in the app. Extension and web wallets
 * use the kit's own modules; the testnet burner is one more module, so connecting,
 * signing and disconnecting are the same calls whichever one is picked.
 * Loaded on demand: the kit is big and most visits never open it.
 */
import { StellarWalletsKit } from "@creit.tech/stellar-wallets-kit/sdk";
import { ModuleType, Networks, type ISupportedWallet, type ModuleInterface } from "@creit.tech/stellar-wallets-kit/types";
import { AlbedoModule } from "@creit.tech/stellar-wallets-kit/modules/albedo";
import { HanaModule } from "@creit.tech/stellar-wallets-kit/modules/hana";
import { RabetModule } from "@creit.tech/stellar-wallets-kit/modules/rabet";
import { VARIAL_ID, VarialModule } from "@creit.tech/stellar-wallets-kit/modules/varial";
import { xBullModule } from "@creit.tech/stellar-wallets-kit/modules/xbull";
import { Keypair } from "@stellar/stellar-sdk";
import { keypairSigner, type Signer } from "@mochlos/sdk";
import { burnerKeypair, BURNER_ID } from "./burner";
import { NET } from "./chain";

const own = () => {
  const kp = burnerKeypair(false);
  if (!kp) throw new Error("There is no burner in this browser yet");
  return keypairSigner(kp, NET.passphrase);
};

class BurnerModule implements ModuleInterface {
  moduleType = ModuleType.HOT_WALLET;
  productId = BURNER_ID;
  productName = "Testnet burner";
  productUrl = "";
  productIcon = "/art/more/wallet-key.webp";
  isAvailable = async () => true;
  getAddress = async () => ({ address: (burnerKeypair(true) as Keypair).publicKey() });
  getNetwork = async () => ({ network: "TESTNET", networkPassphrase: NET.passphrase });
  signTransaction = (xdr: string) => own().signTransaction(xdr, { networkPassphrase: NET.passphrase });
  signAuthEntry = async (entry: string) => {
    const s = own();
    if (!s.signAuthEntry) throw new Error("The burner can't sign authorization entries");
    return s.signAuthEntry(entry, { networkPassphrase: NET.passphrase });
  };
  signMessage = async (): Promise<never> => {
    throw new Error("The burner only signs transactions");
  };
}

StellarWalletsKit.init({
  network: Networks.TESTNET,
  modules: [new BurnerModule(), new VarialModule(), new xBullModule(), new AlbedoModule(), new RabetModule(), new HanaModule()],
});

export type { ISupportedWallet };
export const listWallets = () => StellarWalletsKit.refreshSupportedWallets();

/** Wallets reject with plain `{ code, message }` objects. -4 is the kit's and Freighter's code for a person saying no, or closing the window. */
const asError = (e: unknown) => {
  const { code, message } = (e ?? {}) as { code?: number; message?: string };
  if (code === -4) return new Error("Cancelled in the wallet. Nothing was sent.");
  return e instanceof Error ? e : new Error(message ?? String(e));
};

export interface Connected {
  signer: Signer;
  /** The wallet is set to another network, so it would refuse to sign. */
  wrongNetwork: boolean;
}

/** Some wallets sign for any network and have none of their own to report. */
const elsewhere = () =>
  StellarWalletsKit.getNetwork().then(
    (n) => n.networkPassphrase !== NET.passphrase,
    () => false,
  );

/** Whether Freighter is on another network and which account it would use, without opening its window. No address: it is locked, or this site isn't allowed there yet. */
export async function look(id: string): Promise<{ address?: string; wrongNetwork: boolean } | undefined> {
  if (id !== VARIAL_ID) return undefined;
  StellarWalletsKit.setWallet(id);
  const got = await StellarWalletsKit.selectedModule.getAddress({ skipRequestAccess: true }).catch(() => undefined);
  return { address: got?.address, wrongNetwork: await elsewhere() };
}

/** `quiet`: on page load nobody has pressed anything, so a wallet that would have to ask stays disconnected. */
export async function connect(id: string, quiet = false): Promise<Connected> {
  try {
    StellarWalletsKit.setWallet(id);
    if (quiet && id === VARIAL_ID && !(await look(id))?.address) throw new Error("The wallet would have to ask first");
    const { address } = await StellarWalletsKit.fetchAddress();
    const wrongNetwork = await elsewhere();
    // Freighter allows a site per network: connected on another one, it has to be asked again before it signs here
    let allowed = !wrongNetwork;
    const sign = async (xdr: string) => {
      if (!allowed) await StellarWalletsKit.fetchAddress();
      allowed = true;
      return StellarWalletsKit.signTransaction(xdr, { networkPassphrase: NET.passphrase, address });
    };
    return {
      wrongNetwork,
      signer: {
        publicKey: address,
        // the burner's key is ours, so it can sign and pay a fee bump; a wallet only ever signs an ordinary transaction
        ...(id === BURNER_ID && { keypair: burnerKeypair(false) ?? undefined }),
        signTransaction: (xdr) => sign(xdr).catch((e) => Promise.reject(asError(e))),
        signAuthEntry: (entry) => StellarWalletsKit.signAuthEntry(entry, { networkPassphrase: NET.passphrase, address }).catch((e) => Promise.reject(asError(e))),
      },
    };
  } catch (e) {
    throw asError(e);
  }
}

export const disconnect = () => StellarWalletsKit.disconnect();
