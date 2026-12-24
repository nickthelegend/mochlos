/** A price somebody may set, or leave open. */
export function PriceBox({ id, label, value, set, bad }: { id: string; label: string; value: string; set: (v: string) => void; bad?: boolean }) {
  return (
    <div className={`pbox ${bad ? "is-bad" : ""}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} className="num" inputMode="decimal" autoComplete="off" placeholder="None" value={value} aria-invalid={bad || undefined} onChange={(e) => /^\d{0,6}(\.\d{0,2})?$/.test(e.target.value) && set(e.target.value)} />
    </div>
  );
}
