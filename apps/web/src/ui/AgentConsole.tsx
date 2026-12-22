/** The keeper agent (Claude Haiku) with every tool call visible. Talks to packages/keeper's server. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconArrow, IconSend } from "./icons";
import { AnimatePresence, Btn, Enter, motion, TapButton, usePulse } from "../motion/kit";

/** Haiku answers in light markdown: render paragraphs, "-" bullets and **bold** as React nodes (no HTML injection). */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith("`") && part.endsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part,
  );
}
function renderReply(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) out.push(<ul key={`l${out.length}`}>{list.map((li, i) => <li key={i}>{inline(li)}</li>)}</ul>);
    list = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (/^[-*•]\s+/.test(line)) {
      list.push(line.replace(/^[-*•]\s+/, ""));
      continue;
    }
    flush();
    if (!line) continue;
    const h = line.match(/^#{1,4}\s+(.*)$/);
    out.push(h ? <p key={`p${out.length}`}><strong>{inline(h[1])}</strong></p> : <p key={`p${out.length}`}>{inline(line)}</p>);
  }
  flush();
  return out;
}

const AGENT = (import.meta.env.VITE_MOCHLOS_AGENT_URL as string | undefined) || "";

interface Step {
  name: string;
  input: unknown;
  output?: unknown;
  error?: string;
  ms: number;
}
interface Msg {
  role: "user" | "assistant";
  content: string;
  steps?: Step[];
  model?: string;
}

type Health = { state: "checking" } | { state: "ready"; model: string } | { state: "setup"; reason: string } | { state: "down" };

const TRY = ["What would a keeper do right now?", "Stress the 3× BTC fund at 6 times today's moves", "Quote a EUR note: up to +2% in 1 day at 3x on 100 USDC"];

function summary(s: Step) {
  const args = s.input && typeof s.input === "object" ? Object.values(s.input as Record<string, unknown>).join(", ") : "";
  if (s.error) return `${s.name}(${args}) → error`;
  const o = s.output as Record<string, unknown> | unknown[] | undefined;
  let tail = "ok";
  if (Array.isArray(o)) tail = `${o.length} rows`;
  else if (o && typeof o === "object") {
    const keys = ["leverage", "nav_per_share_usd", "price_usd", "premium_usdc", "usdc_held", "state"].filter((k) => k in o);
    tail = keys.length ? keys.map((k) => `${k.replace(/_usd(c)?$/, "")} ${typeof o[k as keyof typeof o] === "number" ? Number(o[k as keyof typeof o]).toFixed(4) : String(o[k as keyof typeof o])}`).join(", ") : `${Object.keys(o).length} fields`;
  }
  return `${s.name}(${args}) → ${tail}`;
}

export function AgentConsole() {
  const [health, setHealth] = useState<Health>({ state: "checking" });
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  const body = useRef<HTMLDivElement>(null);

  const check = () => {
    setHealth({ state: "checking" });
    fetch(`${AGENT}/api/agent/health`)
      .then((r) => r.json())
      .then((j: { service?: string; ready: boolean; model?: string; setup?: string }) => setHealth(j.service !== "mochlos" ? { state: "down" } : j.ready ? { state: "ready", model: j.model ?? "claude-haiku" } : { state: "setup", reason: j.setup ?? "Setup required: ANTHROPIC_API_KEY" }))
      .catch(() => setHealth({ state: "down" }));
  };
  useEffect(check, []);
  useEffect(() => {
    // only the chat box scrolls, never the page
    if (msgs.length) body.current?.scrollTo({ top: body.current.scrollHeight });
  }, [msgs, busy]);

  const send = async (q: string) => {
    const content = q.trim();
    if (!content || busy || health.state !== "ready") return;
    const next: Msg[] = [...msgs, { role: "user", content }];
    setMsgs(next);
    setText("");
    setBusy(true);
    setErr(undefined);
    try {
      const r = await fetch(`${AGENT}/api/agent`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.map((m) => ({ role: m.role, content: m.content })) }),
      });
      const j = (await r.json()) as { reply?: string; steps?: Step[]; model?: string; error?: string };
      if (!r.ok || j.error) throw new Error(j.error ?? `Agent error ${r.status}`);
      setMsgs([...next, { role: "assistant", content: j.reply ?? "", steps: j.steps ?? [], model: j.model }]);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const ready = health.state === "ready";
  const dotPulse = usePulse<HTMLSpanElement>(health.state);
  return (
    <section className={`agent ${ready ? "" : "is-off"}`} aria-label="Keeper agent">
      <header className="agent-head">
        <img src="/art/ui/agent-puck.webp" alt="" width={56} height={56} className={ready ? "" : "dim"} />
        <div>
          <h2 className="card-title">Ask the agent</h2>
          <span className="muted">{ready ? "Claude Haiku, reading the chain with tools you can see" : health.state === "checking" ? "Looking for the agent server…" : "Needs one setup step"}</span>
        </div>
        <span ref={dotPulse} className={`status-dot ${ready ? "on" : ""}`} aria-label={ready ? "online" : "offline"} />
      </header>
      <div className="agent-body" aria-live="polite" ref={body}>
        {health.state === "down" && (
          <div className="agent-setup">
            <span className="state-tag tag-setup">Setup required</span>
            <p>
              The chat needs the app's own server. Run <code>pnpm start</code> with <code>ANTHROPIC_API_KEY</code> in <code>.env</code>. Everything else on this page works without it.
            </p>
            <Btn type="button" className="btn btn-ghost btn-sm" onClick={check}>
              Check again
            </Btn>
          </div>
        )}
        {health.state === "setup" && (
          <div className="agent-setup">
            <span className="state-tag tag-setup">Setup required</span>
            <p>
              The chat has no Anthropic API key. Put <code>ANTHROPIC_API_KEY</code> in <code>.env</code> and start the app again. Everything else on this page works without it.
            </p>
          </div>
        )}
        {!ready && health.state !== "checking" && (
          <div className="agent-asks">
            <p>With a key it answers questions like these, and shows every tool call it makes:</p>
            <ul>
              {TRY.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {ready && msgs.length === 0 && (
          <div className="agent-intro">
            <p>Ask about a fund, a note or the vault. Every number comes from a tool call against Stellar testnet, and each call is shown with the answer.</p>
            <div className="agent-try">
              {TRY.map((t) => (
                <TapButton key={t} type="button" className="try-chip" disabled={busy} onClick={() => send(t)}>
                  {t} <IconArrow size={18} />
                </TapButton>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) =>
          m.role === "user" ? (
            <Enter as="p" className="bubble-user" key={i}>
              {m.content}
            </Enter>
          ) : (
            <Enter className="bubble-agent" key={i}>
              {m.steps && m.steps.length > 0 && (
                <div className="tool-calls">
                  {m.steps.map((s, j) => (
                    <details key={j} className={`tool ${s.error ? "tool-err" : ""}`}>
                      <summary>
                        <span className="mono">{summary(s)}</span>
                        <span className="mono muted">{s.ms} ms</span>
                      </summary>
                      <pre>{JSON.stringify({ input: s.input, output: s.output, error: s.error }, null, 2)}</pre>
                    </details>
                  ))}
                </div>
              )}
              <div className="agent-reply">{renderReply(m.content)}</div>
            </Enter>
          ),
        )}
        <AnimatePresence>
          {busy && (
            <motion.p className="thinking" aria-label="The agent is working" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
              <span />
              <span />
              <span />
            </motion.p>
          )}
        </AnimatePresence>
        {err && (
          <p className="error-line" role="alert">
            {err}
          </p>
        )}
      </div>
      {ready && (
        <>
      <form
        className="agent-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <label className="sr-only" htmlFor="agent-q">
          Ask the keeper agent
        </label>
        <input id="agent-q" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about a fund, a note or the vault" disabled={!ready || busy} autoComplete="off" />
        <TapButton type="submit" className="send" disabled={!ready || busy || !text.trim()} aria-label="Send">
          <IconSend size={18} />
        </TapButton>
      </form>
        </>
      )}
    </section>
  );
}
