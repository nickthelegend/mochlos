import { cpSync, mkdirSync, mkdtempSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** A copy of the keeper's source in a new folder, so the .env of this checkout, and any key in it, stays out of a test. */
export function copyOfKeeper() {
  const from = fileURLToPath(new URL("../..", import.meta.url));
  const root = mkdtempSync(join(tmpdir(), "mochlos-copy-"));
  const keeper = join(root, "packages/keeper");
  mkdirSync(keeper, { recursive: true });
  cpSync(join(from, "src"), join(keeper, "src"), { recursive: true });
  cpSync(join(from, "package.json"), join(keeper, "package.json"));
  symlinkSync(join(from, "node_modules"), join(keeper, "node_modules"), "dir");
  return { root, keeper };
}
