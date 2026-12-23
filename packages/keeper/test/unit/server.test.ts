import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lastOf, webFile } from "../../src/server.js";

let root: string;
let web: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "mochlos-web-"));
  web = join(root, "dist");
  mkdirSync(join(web, "assets"), { recursive: true });
  writeFileSync(join(web, "index.html"), "app");
  writeFileSync(join(web, "assets/a.js"), "js");
  writeFileSync(join(root, "secret.txt"), "no");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("a long conversation", () => {
  const chat = (n: number) => Array.from({ length: n }, (_, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), content: `${i}` }));
  it("goes to Claude from one of the visitor's own messages on", () => {
    expect(lastOf(chat(9), { messages: 8, letters: 10 }).map((m) => m.content)).toEqual(["2", "3", "4", "5", "6", "7", "8"]);
    expect(lastOf(chat(3), { messages: 8, letters: 10 })).toHaveLength(3);
  });
  it("is cut to size, without empty messages", () => {
    expect(lastOf([{ role: "user", content: " " }, { role: "user", content: "leverage" }], { messages: 8, letters: 5 })).toEqual([{ role: "user", content: "lever" }]);
  });
});

describe("webFile", () => {
  it("serves built files and sends app routes to index.html", () => {
    expect(webFile("/assets/a.js", web)).toBe(join(web, "assets/a.js"));
    expect(webFile("/", web)).toBe(join(web, "index.html"));
    expect(webFile("/funds/XLM3L", web)).toBe(join(web, "index.html"));
  });
  it("answers 404 for a missing asset instead of the app page", () => {
    expect(webFile("/assets/gone.js", web)).toBeNull();
  });
  it("never leaves the build folder", () => {
    for (const p of ["/../secret.txt", "/%2e%2e/secret.txt", "/assets/../../secret.txt", "/..%2fsecret.txt", "/%E0%A4%A"]) expect(webFile(p, web)).toBeNull();
  });
});
