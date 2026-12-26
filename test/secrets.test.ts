import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { scanProject } from "../src/secrets.js";
import { fake, tempDir } from "./helpers.js";

describe("scanProject", () => {
  it("finds .env files and tokens, without returning the values", async () => {
    const dir = await tempDir();
    await writeFile(join(dir, ".env"), "SECRET=1\n");
    await writeFile(join(dir, ".env.example"), "SECRET=\n");
    await writeFile(join(dir, "config.js"), `const t = "${fake("gh" + "p_")}";\n`);
    await mkdir(join(dir, "node_modules", "x"), { recursive: true });
    await writeFile(join(dir, "node_modules", "x", "leak.js"), fake("np" + "m_"));
    const findings = await scanProject(dir);
    expect(findings).toContainEqual({ file: ".env", kind: ".env file" });
    expect(findings).toContainEqual({ file: "config.js", line: 1, kind: "GitHub token" });
    expect(findings.some((f) => f.file === ".env.example")).toBe(false);
    expect(findings.some((f) => f.file.includes("node_modules"))).toBe(false);
    expect(JSON.stringify(findings)).not.toContain("a1B2c3");
  });

  it("sees every file git would commit: non-ASCII names and long lists", async () => {
    const dir = await tempDir();
    execFileSync("git", ["init", "-q"], { cwd: dir });
    // Git's default, whatever this machine is set to.
    execFileSync("git", ["config", "core.quotepath", "true"], { cwd: dir });
    await writeFile(join(dir, ".env"), "SECRET=1\n");
    await writeFile(join(dir, "clé.pem"), "x");
    await writeFile(join(dir, "é.js"), fake("gh" + "p_"));
    const folder = "a-long-folder-name-".repeat(5);
    await mkdir(join(dir, folder));
    await Promise.all(Array.from({ length: 2200 }, (_, i) => writeFile(join(dir, folder, `file-${i}.txt`), "")));
    const findings = await scanProject(dir);
    expect(findings.map((f) => f.file).sort()).toEqual([".env", "clé.pem", "é.js"]);
  }, 60_000);

  it("is clean for an empty folder", async () => {
    expect(await scanProject(await tempDir())).toEqual([]);
  });

  it("skips very large files instead of hanging", async () => {
    const dir = await tempDir();
    await writeFile(join(dir, "big.txt"), "x".repeat(2_000_000));
    expect(await scanProject(dir)).toEqual([]);
  });
});
