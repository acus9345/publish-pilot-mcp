/**
 * Guardrails for the outward tools (create_github_repo, tag_and_release, publish_package):
 * without `confirm` they only return a plan; before running they refuse a dirty tree and
 * possible secrets; every action they run is written to a local log.
 */
import { appendFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { UserError } from "./errors.js";
import { run } from "./exec.js";
import { redact } from "./redact.js";
import { scanProject } from "./secrets.js";

export interface GateOptions {
  /** Run for real. Without it the tool returns its plan and does nothing. */
  confirm?: boolean;
  /** Allow uncommitted changes. */
  allowDirty?: boolean;
}

/** What a gated tool would do, returned instead of doing it. `plan` lists the exact commands, in order. */
export function planResult(plan: string[], facts: Record<string, unknown>): Record<string, unknown> {
  return { needsConfirm: true, ...facts, plan, next: "Show the user this plan. Call again with confirm: true only after they say yes." };
}

/** Uncommitted files in `dir` (`[]` when clean or not a git repo). */
export async function dirtyFiles(dir: string): Promise<string[]> {
  const status = await run("git", ["status", "--porcelain"], { cwd: dir });
  if (status.notFound) throw new UserError("git is not installed. Run install_tool with name 'git'.", "E_TOOL_MISSING");
  if (!status.ok) return [];
  return status.stdout.split(/\r?\n/).filter(Boolean).map((line) => line.replace(/^\s*\S{1,2}\s+/, "").replace(/^"(.*)"$/, "$1"));
}

/** Refuse an outward action on a dirty working tree (unless `allowDirty`) or when secrets would go out. */
export async function guard(dir: string, allowDirty = false): Promise<void> {
  const [dirty, findings] = await Promise.all([allowDirty ? [] : dirtyFiles(dir), scanProject(dir)]);
  if (dirty.length > 0) {
    throw new UserError("There are uncommitted changes. Commit them with git_commit first, or pass allowDirty: true if the user wants them left out.", "E_DIRTY_TREE", { files: dirty.slice(0, 20) });
  }
  if (findings.length > 0) {
    throw new UserError("Possible secrets would be pushed or published. Remove them or add the files to .gitignore, then try again.", "E_SECRETS_FOUND", { findings });
  }
}

/** `%LOCALAPPDATA%\publish-pilot\actions.log` on Windows, `$XDG_STATE_HOME/publish-pilot/actions.log` elsewhere. `PUBLISH_PILOT_LOG` overrides both. */
export function actionLogPath(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.PUBLISH_PILOT_LOG) return env.PUBLISH_PILOT_LOG;
  const base = platform === "win32" ? env.LOCALAPPDATA || join(homedir(), "AppData", "Local") : env.XDG_STATE_HOME || join(homedir(), ".local", "state");
  return join(base, "publish-pilot", "actions.log");
}

function redactValues(value: unknown): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map(redactValues);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactValues(v)]));
  return value;
}

/** Append one JSON line for an outward action. Never throws: a failed log write must not fail the action. */
export async function logAction(tool: string, args: Record<string, unknown>, result: { ok: boolean; exitCode?: number | null }, file = actionLogPath()): Promise<void> {
  const entry = { time: new Date().toISOString(), tool, args: redactValues(args), ok: result.ok, ...(result.exitCode !== undefined ? { exitCode: result.exitCode } : {}) };
  try {
    await mkdir(dirname(file), { recursive: true });
    await appendFile(file, `${JSON.stringify(entry)}\n`);
  } catch {
    // The log is a convenience; the action already happened.
  }
}
