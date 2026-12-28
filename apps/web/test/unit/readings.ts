/** What two funds on testnet answered on 2026-12-28 09:46 UTC, when Reflector's testnet feed had no price for gold. Written by a script, not by hand. */
import { funds, TESTNET, type CrankView, type FundConfig, type FundSnapshot } from "@mochlos/sdk";

export const gold = {
  info: funds(TESTNET).find((f) => f.key === "GOLD2L")!,
  snap: { collateral: 1065403n, collateral_price: 0n, collateral_value: 0n, debt: 1903714421n, debt_price: 99986424342456n, debt_value: 1903455979n, fresh: false, idle_collateral: 109n, idle_debt: 0n, leverage: 0n, nav: -1903455979n, nav_per_share: -9539161n, price_time: 0n, supply: 1995412472n, wind_down: false } as FundSnapshot,
  cfg: { admin: "GALRA4AXG376TAAIN4XLO45RRCKAN45B4ZMX4UXYJRUBL2ZG4KVD6IUU", band_hi: 21000000n, band_lo: 19000000n, bounty_bps: 10, collateral: "CCITLYKFUFFQM7WHFTYEP2BI3KXMSYSVFAW6MAWVK7GR4BWNHSBMDAN5", crank_bps: 20, debt: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA", desk: "CBTR3GUPACGC5KJ5PDFCROYXLJUGGOIXE2OFOIFJEWWDGAXZF6WT72WY", long: true, max_age: 900n, min_drift_bps: 50, name: "Mochlos 2x Gold", oracle: "CCWZ2K7464P3VNEKECIZE2WV7XSVODNKMBAAC3MWQC3AYA2QVNHHV6EX", period: 600n, pool: "CD3KWATO7UUIJYEJNZGDUKJLORHIAASRUNTHGHSD2LW7XHPH4QDZULAC", ripcord: 24000000n, symbol: "GOLD2L", target: 20000000n, usdc: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" } as FundConfig,
  crank: { bounty: 7614856n, drift_bps: 0, due: "band", fresh: false, grow: false, last: 1798043543n, next: 1798044143n, trade: 3806911958n } as CrankView,
};
export const spy = {
  info: funds(TESTNET).find((f) => f.key === "SPY3L")!,
  snap: { collateral: 20686446n, collateral_price: 73611183922500000n, collateral_value: 15227650437n, debt: 10162381539n, debt_price: 99986424342456n, debt_value: 10161001928n, fresh: true, idle_collateral: 153n, idle_debt: 0n, leverage: 30054680n, nav: 5066648509n, nav_per_share: 10133964n, price_time: 1798451100n, supply: 4999670464n, wind_down: false } as FundSnapshot,
  cfg: { admin: "GALRA4AXG376TAAIN4XLO45RRCKAN45B4ZMX4UXYJRUBL2ZG4KVD6IUU", band_hi: 31500000n, band_lo: 28500000n, bounty_bps: 10, collateral: "CBB7UVAE7AVZWGF6RNMUI6PHTLMZMZACRYMDC237TFBEIWQNXSM2FYYQ", crank_bps: 20, debt: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA", desk: "CDU5QHZ33BHXOWZNYBO6GJ6CQN7CUZORHGPSSD4AS5XBZALHUELDEAZC", long: true, max_age: 600n, min_drift_bps: 50, name: "Mochlos 3x SPY", oracle: "CDDK64BA2ZY3GIL5OAYPL3JTHR4TKSTZYX5WQUUQ36PFG3B7CXYD6JTU", period: 86400n, pool: "CAH75BKRYGIHUXKV6ILRF4OMF5ZUJHQYN5NQ5BRILXZIIWEPJRGIB7RM", ripcord: 36000000n, symbol: "SPY3L", target: 30000000n, usdc: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA" } as FundConfig,
  crank: { bounty: 0n, drift_bps: 18, due: "none", fresh: true, grow: false, last: 1798442136n, next: 1798528536n, trade: 27704910n } as CrankView,
};
