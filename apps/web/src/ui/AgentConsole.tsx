/** Component 8: the keeper agent (Claude Haiku) with every tool call visible. Talks to packages/keeper's local server. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { IconSend } from "./icons";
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

const AGENT = (import.meta.env.VITE_MOCHLOS_AGENT_URL as string | undefined) ?? "http://127.0.0.1:8787";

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

const TRY = ["Why is 3× XLM where it is in its band?", "Quote an XLM note: up to +10% in 1 day at 3x on 100 USDC", "What would a keeper do right now?"];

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
  const end = useRef<HTMLDivElement>(null);

  const check = () => {
    setHealth({ state: "checking" });
    fetch(`${AGENT}/api/agent/health`)
      .then((r) => r.json())
      .then((j: { ready: boolean; model?: string; setup?: string }) => setHealth(j.ready ? { state: "ready", model: j.model ?? "claude-haiku" } : { state: "setup", reason: j.setup ?? "Setup required: ANTHROPIC_API_KEY" }))
      .catch(() => setHealth({ state: "down" }));
  };
  useEffect(check, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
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
      if (r.status === 429) throw new Error("Agent busy, try again in 20 s");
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
    <section className="agent" aria-label="Keeper agent">
      <header className="agent-head">
        <img src="/art/ui/agent-puck.webp" alt="" width={40} height={40} className={ready ? "" : "dim"} />
        <div>
          <strong>Keeper agent · Claude Haiku</strong>
          <span className="mono muted">{ready ? (health as { model: string }).model : health.state === "checking" ? "checking the agent server…" : "offline"}</span>
        </div>
        <span ref={dotPulse} className={`status-dot ${ready ? "on" : ""}`} aria-label={ready ? "online" : "offline"} />
      </header>
      <div className="agent-body" aria-live="polite">
        {health.state === "down" && (
          <div className="agent-setup">
            <img src="/art/ui/setup-lock.webp" alt="" width={96} height={96} />
            <span className="state-tag tag-setup">Setup required</span>
            <p>
              The agent server isn't running. Start it with <code>pnpm --filter @mochlos/keeper serve</code> and an <code>ANTHROPIC_API_KEY</code> (loaded from the environment or <code>~/.config/grokbot/anthropic.env</code>). It listens on <code>127.0.0.1:8787</code>.
            </p>
            <Btn type="button" className="btn btn-ghost btn-sm" onClick={check}>
              Check again
            </Btn>
          </div>
        )}
        {health.state === "setup" && (
          <div className="agent-setup">
            <img src="/art/ui/setup-lock.webp" alt="" width={96} height={96} />
            <span className="state-tag tag-setup">Setup required</span>
            <p>The agent server is up but has no Anthropic API key. Add ANTHROPIC_API_KEY to its environment and restart it.</p>
          </div>
        )}
        {ready && msgs.length === 0 && (
          <div className="agent-intro">
            <img className="agent-intro-art float" src="/art/more/agent-chat.webp" alt="" width={96} height={96} loading="lazy" decoding="async" />
            <p>Ask about a fund, a note or the vault. Every number comes from a tool call against Stellar testnet, and each call is shown below the answer.</p>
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
        <div ref={end} />
      </div>
      <form
        className="agent-input"
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
      >
        <span className="model-chip">Haiku</span>
        <label className="sr-only" htmlFor="agent-q">
          Ask the keeper agent
        </label>
        <input id="agent-q" value={text} onChange={(e) => setText(e.target.value)} placeholder={ready ? "Ask about a fund, note or the vault" : "Agent offline"} disabled={!ready || busy} autoComplete="off" />
        <TapButton type="submit" className="send" disabled={!ready || busy || !text.trim()} aria-label="Send">
          <IconSend size={18} />
        </TapButton>
      </form>
      <div className="agent-try">
        <span>Try:</span>
        {TRY.map((t) => (
          <TapButton key={t} type="button" className="try-chip" disabled={!ready || busy} onClick={() => send(t)}>
            {t}
          </TapButton>
        ))}
      </div>
    </section>
  );
}
