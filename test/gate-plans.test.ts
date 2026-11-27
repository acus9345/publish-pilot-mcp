import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createGithubRepo, publishPackage } from "../src/ops.js";
import { tempDir } from "./helpers.js";

// Logged in everywhere, every name free, nothing published: the plans are built without the network.
vi.mock("../src/preflight.js", async (original) => ({
  ...(await original<typeof import("../src/preflight.js")>()),
  authFor: vi.fn(async (service: string) => ({ service, loggedIn: true, detail: "Logged in." })),
}));
vi.mock("../src/names.js", async (original) => ({
  ...(await original<typeof import("../src/names.js")>()),
  githubLogin: vi.fn(async () => "octocat"),
  checkRepoName: vi.fn(async (_owner: string, name: string) => ({ name, valid: true, available: true })),
}));

const git = (cwd: string, ...args: string[]): string => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

async function project(name: string): Promise<string> {
  const dir = await tempDir();
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.name", "Test");
  git(dir, "config", "user.email", "test@example.com");
  await writeFile(join(dir, "package.json"), JSON.stringify({ name, version: "0.1.0" }));
  await writeFile(join(dir, ".gitignore"), "node_modules/");
  git(dir, "add", "-A");
  git(dir, "commit", "-m", "init");
  return dir;
}

let log: string;
beforeAll(async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));
  log = join(await tempDir(), "actions.log");
  vi.stubEnv("PUBLISH_PILOT_LOG", log);
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("publish_package plan", () => {
  it("lists the dry run and the publish, and runs nothing without confirm", async () => {
    const dir = await project("@me/pkg");
    expect(await publishPackage(dir, { openBrowser: false })).toMatchObject({
      needsConfirm: true,
      package: "@me/pkg",
      version: "0.1.0",
      registry: "npm",
      plan: ["npm publish --access public --dry-run", "npm publish --access public"],
    });
    await expect(readFile(log, "utf8")).rejects.toThrow();
  });

  it("refuses a dirty tree before showing a plan", async () => {
    const dir = await project("pkg");
    await writeFile(join(dir, "wip.js"), "x");
    await expect(publishPackage(dir, { openBrowser: false })).rejects.toMatchObject({ code: "E_DIRTY_TREE" });
    expect(await publishPackage(dir, { openBrowser: false, allowDirty: true })).toMatchObject({ needsConfirm: true, plan: ["npm publish --dry-run", "npm publish"] });
  });
});

describe("create_github_repo plan", () => {
  it("shows the repo, visibility, commit and exact command, and creates nothing", async () => {
    const dir = await project("pkg");
    const result = await createGithubRepo(dir, "my-tool", "private", "A tool");
    expect(result).toMatchObject({
      needsConfirm: true,
      repo: "octocat/my-tool",
      visibility: "private",
      commit: git(dir, "rev-parse", "--short", "HEAD"),
      plan: ['gh repo create my-tool --private --source . --remote origin --push --description "A tool"'],
    });
    expect(git(dir, "remote")).toBe("");
  });

  it("refuses when secrets would be pushed", async () => {
    const dir = await project("pkg");
    await writeFile(join(dir, ".env"), "X=1");
    await expect(createGithubRepo(dir, "my-tool", "public", undefined, { allowDirty: true })).rejects.toMatchObject({ code: "E_SECRETS_FOUND" });
  });
});
