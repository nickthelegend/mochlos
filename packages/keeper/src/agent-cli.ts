// pnpm agent "Explain the 3x XLM fund right now"
import Anthropic from "@anthropic-ai/sdk";
import { loadAnthropicKey } from "./env.js";
import { MODEL, runAgent } from "./agent.js";

const key = loadAnthropicKey();
if (!key) {
  console.error("Setup required: ANTHROPIC_API_KEY (set it in the environment or in .env)");
  process.exit(2);
}
const q = process.argv.slice(2).join(" ") || "Explain each Mochlos fund right now and whether a keeper needs to act.";
console.log(`model ${MODEL}\n> ${q}\n`);
const client = new Anthropic({ apiKey: key });
const turn = await runAgent((call) => client.messages.create(call), [{ role: "user", content: q }], (s) => {
  console.log(`  tool ${s.name}(${JSON.stringify(s.input)}) ${s.error ? "ERROR " + s.error : "ok"} ${s.ms} ms`);
});
console.log(`\n${turn.reply}\n\n(${turn.usage.input} in / ${turn.usage.output} out tokens)`);
