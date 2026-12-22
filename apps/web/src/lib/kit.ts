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
import { VarialModule } from "@creit.tech/stellar-wallets-kit/modules/varial";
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

/** Wallets reject with plain `{ code, message }` objects. */
const asError = (e: unknown) => (e instanceof Error ? e : new Error((e as { message?: string })?.message ?? String(e)));

export interface Connected {
  signer: Signer;
  /** The wallet is set to another network, so it would refuse to sign. */
  wrongNetwork: boolean;
}

export async function connect(id: string): Promise<Connected> {
  try {
    StellarWalletsKit.setWallet(id);
    const { address } = await StellarWalletsKit.fetchAddress();
    // some wallets sign for any network and have none of their own to report
    const net = await StellarWalletsKit.getNetwork().catch(() => null);
    return {
      wrongNetwork: !!net && net.networkPassphrase !== NET.passphrase,
      signer: {
        publicKey: address,
        signTransaction: (xdr) => StellarWalletsKit.signTransaction(xdr, { networkPassphrase: NET.passphrase, address }).catch((e) => Promise.reject(asError(e))),
        signAuthEntry: (entry) => StellarWalletsKit.signAuthEntry(entry, { networkPassphrase: NET.passphrase, address }).catch((e) => Promise.reject(asError(e))),
      },
    };
  } catch (e) {
    throw asError(e);
  }
}

export const disconnect = () => StellarWalletsKit.disconnect();
