/** Closed all day, and days that end at 1 pm: https://www.nyse.com/trade/hours-calendars. Nasdaq keeps the same days. */
const HOLIDAYS = ["2026-12-25", "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24"];
const SHORT_DAYS = ["2026-12-24", "2027-11-26"];
const NY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const trades = (day: string) => ![0, 6].includes(new Date(`${day}T12:00Z`).getUTCDay()) && !HOLIDAYS.includes(day);
const after = (day: string) => new Date(Date.parse(`${day}T12:00Z`) + 86_400_000).toISOString().slice(0, 10);

/**
 * `open`: 9:30 to 16:00 in New York. `thin`: before and after that, and since December 6 2026 at night too, from 21:00 to 4:00
 * for the next trading day. `closed`: weekends, holidays with the night before them, and 20:00 to 21:00.
 */
export type Hours = "open" | "thin" | "closed";
/** A note for the page, not a rule: the tokens trade around the clock and so does the contract. */
export function exchangeHours(at = Date.now()): Hours {
  const p = Object.fromEntries(NY.formatToParts(at).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`, min = Number(p.hour) * 60 + Number(p.minute);
  if (min >= 1260) return trades(after(day)) ? "thin" : "closed";
  if (!trades(day)) return "closed";
  const [bell, late] = SHORT_DAYS.includes(day) ? [780, 1020] : [960, 1200];
  return min < 570 ? "thin" : min < bell ? "open" : min < late ? "thin" : "closed";
}
/** When the regular hours begin again. */
export function nextBell(at = Date.now()): number {
  let t = Math.ceil(at / 1_800_000) * 1_800_000;
  while (exchangeHours(t) !== "open") t += 1_800_000;
  return t;
}
/** Where the shares are listed. */
export const exchangeOf = (id: string) => (["SPY", "GLD"].includes(id) ? "NYSE Arca" : "Nasdaq");
