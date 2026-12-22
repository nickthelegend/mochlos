/**
 * A test wallet that speaks Freighter's page protocol (Freighter is now called Varial). It is NOT the Freighter
 * extension: it stands where the extension's content script and background would, so the app, Stellar Wallets Kit and
 * @stellar/freighter-api run unchanged and cannot tell the difference.
 *
 * Written from the extension's source, stellar/freighter at 5a67fd84:
 *   extension/src/contentScript/helpers/redirectMessagesToBackground.ts     the messages
 *   extension/src/background/messageListener/freighterApiMessageListener.ts the answers
 *   extension/src/background/messageListener/handlers/{grantAccess,signTransaction}.ts
 *   extension/src/popup/helpers/account.ts (signFlowAccountSelector)        which account signs
 *   extension/src/popup/helpers/useIsDomainListedAllowed.ts                 a site that isn't allowed can't get a signature
 *
 * Keys stay in this Node process. The page only ever gets public keys and signed transactions.
 * Needs @stellar/stellar-sdk 17 and any Playwright browser context; nothing here knows about Mochlos.
 *
 *   const wallet = new TestFreighter({ accounts: [Keypair.random()] });
 *   await wallet.install(context);              // before the first page.goto
 *   wallet.answer = "reject";                   // "approve" | "reject" | "close", or a function of the request
 *
 * Not imitated: hardware wallets, message and auth-entry signing, the sidebar, transaction scans, memo checks and the
 * warning the extension shows on http:// sites.
 */
import { Networks, TransactionBuilder } from "@stellar/stellar-sdk";

const REQUEST = "FREIGHTER_EXTERNAL_MSG_REQUEST";
const RESPONSE = "FREIGHTER_EXTERNAL_MSG_RESPONSE";

const error = (code, message) => ({ apiError: { code, message }, error: message });
const DECLINED = error(-4, "The user rejected this request.");
const INTERNAL = error(-1, "The wallet encountered an internal error. Please try again or contact the wallet if the problem persists.");

const DETAILS = {
  TESTNET: { network: "TESTNET", networkName: "Test Net", networkUrl: "https://horizon-testnet.stellar.org", networkPassphrase: Networks.TESTNET, sorobanRpcUrl: "https://soroban-testnet.stellar.org" },
  PUBLIC: { network: "PUBLIC", networkName: "Main Net", networkUrl: "https://horizon.stellar.org", networkPassphrase: Networks.PUBLIC, sorobanRpcUrl: undefined },
};

export class TestFreighter {
  /** What the person does with the next window: "approve", "reject", "close", or (request) => one of them. */
  answer = "approve";
  /** Every window opened: { kind, locked, wrongNetwork?, notAllowed?, answer, signer?, xdr? }. */
  windows = [];
  #accounts;
  #allowed = new Set();

  constructor({ accounts, network = "TESTNET", locked = false }) {
    this.#accounts = accounts;
    this.active = accounts[0]?.publicKey();
    this.network = network;
    this.locked = locked;
  }

  get addresses() {
    return this.#accounts.map((k) => k.publicKey());
  }
  add(keypair) {
    this.#accounts.push(keypair);
  }
  remove(address) {
    this.#accounts = this.#accounts.filter((k) => k.publicKey() !== address);
    if (this.active === address) this.active = this.#accounts[0]?.publicKey();
  }
  /** As if this account had said yes to the site before. */
  allow(address, host) {
    this.#allowed.add(`${this.network}|${address}|${host}`);
  }
  /** Take the site off the allowed list of every account. */
  forgetSites() {
    this.#allowed.clear();
  }

  /** Put the wallet in a Playwright context. Every page it opens afterwards has it. */
  async install(context) {
    await context.exposeBinding("__testFreighter", ({ frame }, message) => this.#reply(message, new URL(frame.url()).host));
    await context.addInitScript(
      ({ REQUEST, RESPONSE }) => {
        const ask = window.__testFreighter;
        window.addEventListener("message", async (e) => {
          if (e.source !== window || e.data?.source !== REQUEST) return;
          const answer = await ask(JSON.parse(JSON.stringify(e.data)));
          // "messagedId" is the extension's own spelling
          window.postMessage({ source: RESPONSE, messagedId: e.data.messageId, ...answer }, window.location.origin);
        });
      },
      { REQUEST, RESPONSE },
    );
  }

  /** The site is allowed per account and network, as in the extension. */
  #key = (host) => `${this.network}|${this.active}|${host}`;
  #visible = (host) => !this.locked && this.#allowed.has(this.#key(host));

  /** Opens "the window" and returns true when the person approves. Approving a locked wallet means typing its password. */
  async #window(request) {
    const locked = this.locked;
    const answer = typeof this.answer === "function" ? await this.answer(request) : this.answer;
    const row = { ...request, locked, answer };
    this.windows.push(row);
    if (answer !== "approve") return undefined;
    this.locked = false;
    return row;
  }

  async #reply(m, host) {
    switch (m.type) {
      case "REQUEST_CONNECTION_STATUS":
        return { isConnected: true };
      case "REQUEST_ALLOWED_STATUS":
        return { isAllowed: this.#visible(host) };
      case "REQUEST_PUBLIC_KEY":
        return { publicKey: this.#visible(host) ? this.active : "" };
      case "REQUEST_NETWORK":
        return { network: DETAILS[this.network].network };
      case "REQUEST_NETWORK_DETAILS":
        return { networkDetails: DETAILS[this.network] };
      case "REQUEST_USER_INFO":
        return { userInfo: { publicKey: this.#visible(host) ? this.active : "" } };
      case "REQUEST_ACCESS":
      case "SET_ALLOWED_STATUS": {
        if (!this.#visible(host)) {
          if (!(await this.#window({ kind: "connect", host }))) return DECLINED;
          this.#allowed.add(this.#key(host));
        }
        return m.type === "REQUEST_ACCESS" ? { publicKey: this.active } : { isAllowed: true };
      }
      case "SUBMIT_TRANSACTION":
        return this.#sign(m, host);
      case "DISCONNECT":
        this.#allowed.delete(this.#key(host));
        return {};
      default:
        return INTERNAL; // message and auth-entry signing: not imitated, so never a pretend signature
    }
  }

  async #sign({ transactionXdr, networkPassphrase = Networks.PUBLIC, address, accountToSign = address }, host) {
    let tx;
    try {
      tx = TransactionBuilder.fromXDR(transactionXdr, networkPassphrase);
    } catch {
      return INTERNAL;
    }
    // the extension shows "Varial is set to …", and closing it is all a person can do
    if (networkPassphrase !== DETAILS[this.network].networkPassphrase) {
      this.windows.push({ kind: "sign", host, wrongNetwork: true, locked: this.locked, answer: "close" });
      return DECLINED;
    }
    // the asked-for account becomes the active one if the wallet has it; otherwise the active account signs
    if (this.addresses.includes(accountToSign)) this.active = accountToSign;
    const key = this.#accounts.find((k) => k.publicKey() === this.active);
    // a site this account never allowed on this network: the button is switched off, so again only closing is left
    if (!this.#allowed.has(this.#key(host))) {
      this.windows.push({ kind: "sign", host, notAllowed: true, locked: this.locked, answer: "close" });
      return DECLINED;
    }
    const row = await this.#window({ kind: "sign", host, feeBump: "innerTransaction" in tx, xdr: transactionXdr });
    if (!row || !key) return DECLINED;
    tx.sign(key);
    row.signer = key.publicKey();
    return { signedTransaction: tx.toXDR(), signerAddress: key.publicKey() };
  }
}
