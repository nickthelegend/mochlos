/** The keeper agent (Claude Haiku) with every tool call visible. Talks to packages/keeper's server. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { num } from "../lib/format";
import { IconArrow, IconSend } from "./icons";
import { AnimatePresence, Btn, Enter, motion, TapButton } from "../motion/kit";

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

/** On your own computer the chat says what is missing. A visitor online can't change that, so they get one plain sentence. */
const LOCAL = /^(localhost|127(\.\d+){3}|\[::1\])$/.test(location.hostname);
const RUN_IT = "https://github.com/nickthelegend/mochlos#try-it-in-60-seconds";
const SILENT = "The chat isn't answering.";

type Health = { state: "checking" } | { state: "ready"; model: string } | { state: "setup"; reason: string } | { state: "full" } | { state: "down" };

/** A few words to press, and the whole question they send. */
const TRY: [string, string][] = [
  ["$100 on SPY at 20×", "What would a $100 long on SPY at 20x come to right now?"],
  ["What needs levelling?", "What would a keeper do right now?"],
  ["Stress 3× SPY", "Stress the 3× SPY fund at 6 times today's moves"],
];

function summary(s: Step) {
  const args = s.input && typeof s.input === "object" ? Object.values(s.input as Record<string, unknown>).join(", ") : "";
  if (s.error) return `${s.name}(${args}) → error`;
  const o = s.output as Record<string, unknown> | unknown[] | undefined;
  let tail = "ok";
  if (Array.isArray(o)) tail = `${o.length} rows`;
  else if (o && typeof o === "object") {
    const keys = ["liquidated_at", "leverage", "nav_per_share_usd", "price_usd", "premium_usdc", "usdc_held", "state"].filter((k) => k in o);
    tail = keys.length ? keys.map((k) => `${k.replace(/_usd(c)?$/, "")} ${typeof o[k as keyof typeof o] === "number" ? num(Number(o[k as keyof typeof o]), 4) : String(o[k as keyof typeof o])}`).join(", ") : `${Object.keys(o).length} fields`;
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
    fetch("/api/agent/health", { signal: AbortSignal.timeout(10_000) })
      .then((r) => r.json())
      .then((j: { service?: string; ready: boolean; full?: boolean; model?: string; setup?: string }) => setHealth(j.service !== "mochlos" ? { state: "down" } : j.full ? { state: "full" } : j.ready ? { state: "ready", model: j.model ?? "claude-haiku" } : { state: "setup", reason: j.setup ?? "Setup required: ANTHROPIC_API_KEY" }))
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
      const r = await fetch("/api/agent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next.map((m) => ({ role: m.role, content: m.content })) }),
        signal: AbortSignal.timeout(110_000),
      });
      const j = (await r.json().catch(() => ({ error: SILENT }))) as { reply?: string; steps?: Step[]; model?: string; error?: string; full?: boolean };
      if (j.full) return setHealth({ state: "full" });
      if (r.status >= 500 && !LOCAL) throw new Error(SILENT);
      if (!r.ok || j.error) throw new Error(j.error ?? `Agent error ${r.status}`);
      setMsgs([...next, { role: "assistant", content: j.reply ?? "", steps: j.steps ?? [], model: j.model }]);
    } catch (e) {
      const { name, message } = e as Error;
      setErr(name === "TimeoutError" || /failed to fetch|network ?error|load failed/i.test(message) ? SILENT : message);
    } finally {
      setBusy(false);
    }
  };

  const ready = health.state === "ready";
  const off = health.state !== "ready" && health.state !== "checking";
  return (
    <section className={`agent paper ${ready ? "" : "is-off"}`} aria-labelledby="agent-title">
      <div className="wrap agent-in">
        <div className="agent-side">
          <h2 id="agent-title">Ask it.</h2>
          {off && !LOCAL ? (
            <div className="agent-setup">
              <p>
                <b>{health.state === "full" ? "The chat is full for today." : "The chat is off here."}</b>
                <span>
                  <a href={RUN_IT} target="_blank" rel="noreferrer">
                    Run Mochlos yourself
                  </a>{" "}
                  to use it.
                </span>
              </p>
            </div>
          ) : off ? (
            <div className="agent-setup">
              <p>
                <b>Setup required</b>
                {health.state === "setup" ? "ANTHROPIC_API_KEY is missing." : "The agent server is off."}
              </p>
              <Btn type="button" className="btn btn-ghost btn-md" onClick={check}>
                Check again
              </Btn>
            </div>
          ) : (
            <div className="agent-try">
              {TRY.map(([t, q]) => (
                <TapButton key={t} type="button" disabled={!ready || busy} onClick={() => send(q)}>
                  {t} <IconArrow size={20} />
                </TapButton>
              ))}
            </div>
          )}
        </div>
        <div className="agent-chat">
          <div className="agent-body" aria-live="polite" ref={body}>
            {msgs.length === 0 && <img src="/art/ui/agent-puck.webp" alt="" width={220} height={220} />}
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
              <p className={LOCAL ? "error-line" : "agent-note"} role="alert">
                {err}
              </p>
            )}
          </div>
          {!off && (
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
              <input id="agent-q" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about any fund or note" disabled={!ready || busy} autoComplete="off" />
              <TapButton type="submit" className="send" disabled={!ready || busy || !text.trim()} aria-label="Send">
                <IconSend size={20} />
              </TapButton>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
