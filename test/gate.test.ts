import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UserError, errorJson } from "../src/errors.js";
import { actionLogPath, dirtyFiles, guard, logAction } from "../src/gate.js";
import { tagAndRelease } from "../src/ops.js";
import { createServer } from "../src/server.js";
import { fake, tempDir } from "./helpers.js";

const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

/** A committed project with a bare "origin" next to it. */
async function project(): Promise<{ dir: string; remote: string }> {
  const remote = await tempDir();
  const dir = await tempDir();
  git(remote, "init", "--bare", "-b", "main");
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "x", version: "1.2.3" }));
  git(dir, "add", "-A");
  git(dir, "commit", "-m", "init");
  git(dir, "remote", "add", "origin", remote);
  return { dir, remote };
}

const refused = (promise: Promise<unknown>): Promise<UserError> => promise.then(() => expect.fail("expected a refusal"), (e: unknown) => e as UserError);

let log: string;
let savedLog: string | undefined;
beforeEach(async () => {
  savedLog = process.env.PUBLISH_PILOT_LOG;
  log = join(await tempDir(), "actions.log");
  process.env.PUBLISH_PILOT_LOG = log;
});
afterEach(() => {
  process.env.PUBLISH_PILOT_LOG = savedLog;
});

describe("error codes", () => {
  it("returns a code, the message and any details", () => {
    expect(errorJson(new UserError("Bad.", "E_DIRTY_TREE", { files: ["a"] }))).toEqual({ error: { code: "E_DIRTY_TREE", message: "Bad.", details: { files: ["a"] } } });
    expect(errorJson(new UserError("Bad."))).toEqual({ error: { code: "E_INPUT", message: "Bad." } });
    expect(errorJson(new Error("boom"))).toEqual({ error: { code: "E_INTERNAL", message: "boom" } });
  });
});

describe("action log", () => {
  it("lives in LOCALAPPDATA on Windows and XDG_STATE_HOME elsewhere", () => {
    expect(actionLogPath({ LOCALAPPDATA: "C:\\L" }, "win32")).toBe(join("C:\\L", "publish-pilot", "actions.log"));
    expect(actionLogPath({ XDG_STATE_HOME: "/s" }, "linux")).toBe(join("/s", "publish-pilot", "actions.log"));
    expect(actionLogPath({}, "darwin")).toMatch(/\.local[\\/]state[\\/]publish-pilot[\\/]actions\.log$/);
    expect(actionLogPath({ PUBLISH_PILOT_LOG: "/x.log", XDG_STATE_HOME: "/s" }, "linux")).toBe("/x.log");
  });

  it("appends one JSON line per action with secrets redacted", async () => {
    const token = fake("npm_");
    await logAction("publish_package", { dir: "/p", notes: [`token ${token}`] }, { ok: true, exitCode: 0 });
    await logAction("tag_and_release", { dir: "/p" }, { ok: false, exitCode: 1 });
    const text = await readFile(log, "utf8");
    expect(text).not.toContain(token);
    const lines = text.trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines).toMatchObject([
      { tool: "publish_package", args: { dir: "/p", notes: ["token ***"] }, ok: true, exitCode: 0 },
      { tool: "tag_and_release", ok: false, exitCode: 1 },
    ]);
  });
});

describe("guard", () => {
  it("refuses a dirty tree unless allowed, and secrets always", async () => {
    const { dir } = await project();
    expect(await dirtyFiles(dir)).toEqual([]);
    await guard(dir);
    await writeFile(join(dir, "new file.txt"), "x");
    expect(await dirtyFiles(dir)).toEqual(["new file.txt"]);
    expect(await refused(guard(dir))).toMatchObject({ code: "E_DIRTY_TREE", details: { files: ["new file.txt"] } });
    await guard(dir, true);
    await writeFile(join(dir, ".env"), "X=1");
    expect(await refused(guard(dir, true))).toMatchObject({ code: "E_SECRETS_FOUND", details: { findings: [{ file: ".env" }] } });
  });

  it("treats a folder outside git as clean", async () => {
    expect(await dirtyFiles(await tempDir())).toEqual([]);
  });
});

describe("tag_and_release gate", () => {
  it("returns the plan and does nothing without confirm", async () => {
    const { dir, remote } = await project();
    const result = await tagAndRelease(dir, { createRelease: false });
    expect(result).toMatchObject({
      needsConfirm: true,
      tag: "v1.2.3",
      commit: git(dir, "rev-parse", "--short", "HEAD"),
      branch: "main",
      release: "none",
      plan: ["git tag -a v1.2.3 -m v1.2.3", "git push --atomic origin HEAD refs/tags/v1.2.3"],
    });
    expect(git(dir, "tag", "--list")).toBe("");
    expect(git(remote, "branch", "--list")).toBe("");
    await expect(readFile(log, "utf8")).rejects.toThrow();
  }, 30_000);

  it("plans a pushed release without the tag step when the tag exists", async () => {
    const { dir } = await project();
    git(dir, "tag", "-a", "v1.2.3", "-m", "v1.2.3");
    const result = await tagAndRelease(dir, { createRelease: false });
    expect(result.plan).toEqual(["git push --atomic origin HEAD refs/tags/v1.2.3"]);
  }, 30_000);

  it("refuses a dirty tree even with confirm, unless allowDirty", async () => {
    const { dir } = await project();
    await writeFile(join(dir, "wip.txt"), "x");
    expect(await refused(tagAndRelease(dir, { createRelease: false, confirm: true }))).toMatchObject({ code: "E_DIRTY_TREE" });
    expect(git(dir, "tag", "--list")).toBe("");
    expect(await tagAndRelease(dir, { createRelease: false, allowDirty: true })).toMatchObject({ needsConfirm: true });
  }, 30_000);

  it("runs with confirm and logs the action", async () => {
    const { dir, remote } = await project();
    expect(await tagAndRelease(dir, { createRelease: false, confirm: true })).toMatchObject({ ok: true, tag: "v1.2.3" });
    expect(git(remote, "rev-parse", "v1.2.3^{commit}")).toBe(git(dir, "rev-parse", "HEAD"));
    const entry = JSON.parse((await readFile(log, "utf8")).trim()) as Record<string, unknown>;
    expect(entry).toMatchObject({ tool: "tag_and_release", args: { dir, tag: "v1.2.3", createRelease: false }, ok: true, exitCode: 0 });
  }, 30_000);
});

describe("gated tools over MCP", () => {
  it("take confirm and allowDirty; other tools don't", async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverTransport);
    const client = new Client({ name: "test", version: "0.0.0" });
    await client.connect(clientTransport);
    try {
      const { tools } = await client.listTools();
      const gated = tools.filter((t) => "confirm" in (t.inputSchema.properties ?? {})).map((t) => t.name);
      expect(gated.sort()).toEqual(["create_github_repo", "publish_package", "tag_and_release"]);
      for (const tool of tools.filter((t) => gated.includes(t.name))) expect(tool.inputSchema.properties).toHaveProperty("allowDirty");

      const { dir } = await project();
      const plan = await client.callTool({ name: "tag_and_release", arguments: { dir, createRelease: false } });
      expect(plan.isError).toBeFalsy();
      expect(JSON.parse((plan.content as { text: string }[])[0]!.text)).toMatchObject({ needsConfirm: true, tag: "v1.2.3" });

      await writeFile(join(dir, "wip.txt"), "x");
      const dirty = await client.callTool({ name: "tag_and_release", arguments: { dir, confirm: true } });
      expect(dirty.isError).toBe(true);
      expect(JSON.parse((dirty.content as { text: string }[])[0]!.text)).toMatchObject({ error: { code: "E_DIRTY_TREE", details: { files: ["wip.txt"] } } });
    } finally {
      await client.close();
    }
  }, 30_000);
});
