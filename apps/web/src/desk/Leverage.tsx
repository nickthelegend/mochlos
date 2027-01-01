/** Leverage: a slider with marks, and the number. The marks stand at equal distances, so that 2x and 5x don't lie on top of each other under 50x. */
import { useEffect, useState, type CSSProperties } from "react";
import { levMarks, MIN_LEV } from "../lib/trade";

const PER = 1000;

export function Leverage({ value, max, set }: { value: number; max: number; set: (v: number) => void }) {
  const marks = levMarks(max);
  const last = marks.length - 1;
  const at = (v: number) => {
    const i = Math.min(last - 1, marks.findLastIndex((m) => m <= v));
    return last < 1 ? 0 : (i + (v - marks[i]) / (marks[i + 1] - marks[i])) * PER;
  };
  const from = (x: number) => {
    const i = Math.min(last - 1, Math.floor(x / PER));
    return last < 1 ? max : Math.round(marks[i] + (x / PER - i) * (marks[i + 1] - marks[i]));
  };
  const fit = (v: number) => Math.max(MIN_LEV, Math.min(max, v));
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const share = last < 1 ? 1 : at(value) / (last * PER);
  return (
    <div className="flex items-start gap-4">
      <div className="min-w-0 flex-1">
        <input
          type="range"
          className="lev block"
          aria-label="Leverage"
          aria-valuetext={`${value}x`}
          min={0}
          max={Math.max(1, last * PER)}
          value={at(value)}
          style={{ "--at": `calc(11px + (100% - 22px) * ${share})` } as CSSProperties}
          onChange={(e) => set(fit(from(Number(e.target.value))))}
          onKeyDown={(e) => {
            const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
            if (!by) return;
            e.preventDefault();
            set(fit(value + by));
          }}
        />
        <div className="relative mx-[11px] h-6">
          {marks.map((m, i) => (
            <button key={m} type="button" tabIndex={-1} onClick={() => set(m)} className={`num absolute top-0 -translate-x-1/2 px-1 text-[13px] leading-5 max-lg:-mt-1 max-lg:py-1 ${m === value ? "font-medium text-t1" : "text-t3 hover:text-t1"}`} style={{ left: `${last ? (i / last) * 100 : 100}%` }}>
              {m}x
            </button>
          ))}
        </div>
      </div>
      <label className="fbox num flex h-10 w-[68px] shrink-0 items-center rounded-[10px] bg-raised px-3 text-[16px] font-medium">
        <input
          inputMode="numeric"
          aria-label="Leverage, a number"
          className="w-full min-w-0 bg-transparent text-right outline-none"
          value={text}
          onChange={(e) => {
            if (!/^\d{0,3}$/.test(e.target.value)) return;
            setText(e.target.value);
            const v = Number(e.target.value);
            if (v >= MIN_LEV && v <= max) set(v);
          }}
          onBlur={() => {
            const v = fit(Number(text) || value);
            set(v);
            setText(String(v));
          }}
        />
        x
      </label>
    </div>
  );
}
