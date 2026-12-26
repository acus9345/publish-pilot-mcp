/**
 * Safety rules shared by every tool: no destructive commands and
 * only real registry / GitHub hosts may be opened in the browser.
 */

/** `git <subcommand>`, with options such as `-C dir` or `-c key=value` in between. */
const git = (subcommand: string, flags = "i"): RegExp =>
  new RegExp(String.raw`\bgit(?:\.exe)?(?:\s+(?:-[cC]\s+(?:[^\s"']|"[^"]*"|'[^']*')+|(?!-[cC]\s)--?[A-Za-z][\w-]*(?:=\S+)?))*\s+${subcommand}`, flags);

const DESTRUCTIVE: { pattern: RegExp; reason: string }[] = [
  { pattern: git(String.raw`push\b[^\n]*(\s--force\b|\s-f\b|\s--force-with-lease\b|\s--delete\b|\s:\S)`), reason: "force-push or remote delete" },
  // `-uf`, `-d`, `--mirror`, `--prune` and `+main` do the same.
  { pattern: git(String.raw`push\b[^\n;&|]*\s(-[a-z]*[fd][a-z]*\b|--mirror\b|--prune\b|["']?\+\S)`), reason: "force-push or remote delete" },
  { pattern: git(String.raw`tag\s+(-d|--delete)\b`), reason: "deleting a tag" },
  { pattern: git(String.raw`reset\s+--hard\b`), reason: "discarding local work" },
  { pattern: git(String.raw`clean\s+-[a-z]*f`), reason: "deleting untracked files" },
  { pattern: git(String.raw`branch\s+-D\b`, ""), reason: "force-deleting a branch" },
  { pattern: /\bnpm\s+(unpublish|deprecate)\b/i, reason: "unpublishing or deprecating a package" },
  { pattern: /\bcargo\s+yank\b/i, reason: "yanking a crate" },
  { pattern: /\bgh\s+repo\s+(delete|archive)\b/i, reason: "deleting or archiving a repository" },
  { pattern: /\bgh\s+release\s+delete\b/i, reason: "deleting a release" },
  { pattern: /\bgh\s+auth\s+(logout|token)\b/i, reason: "logging out or printing a token" },
  { pattern: /\bnpm\s+(logout|token)\b/i, reason: "logging out or managing tokens" },
  { pattern: /\brm\s+(?:-\S+\s+)*(?:-[a-z]*r[a-z]*|--recursive)\s+(?:-\S+\s+)*(\/|~|\*|\.\s*$)/i, reason: "recursive delete of a broad path" },
  { pattern: /\bRemove-Item\b[^\n]*-Recurse/i, reason: "recursive delete" },
  { pattern: /\b(rd|rmdir)\s+\/s\b/i, reason: "recursive delete" },
  { pattern: /\bformat(\.com)?\s+[a-z]:/i, reason: "formatting a drive" },
];

/** Returns why a command is refused, or `null` when it is allowed. */
export function checkCommand(command: string): string | null {
  for (const { pattern, reason } of DESTRUCTIVE) {
    if (pattern.test(command)) {
      return `Refused: this command looks destructive (${reason}). publish-pilot never deletes, force-pushes or unpublishes. Use a non-destructive fix instead, such as releasing a new version.`;
    }
  }
  return null;
}

export const ALLOWED_HOSTS = ["github.com", "npmjs.com", "pypi.org", "crates.io"] as const;

/** True when `url` is https and on github.com, npmjs.com, pypi.org or crates.io (or a subdomain). */
export function isAllowedUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  return ALLOWED_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}
