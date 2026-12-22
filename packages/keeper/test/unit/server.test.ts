import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { webFile } from "../../src/server.js";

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
