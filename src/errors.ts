/**
 * Stable error codes. Clients and prompts can branch on the code; the message may change.
 * - E_INPUT: a bad argument. E_NOT_FOUND: no such folder, manifest or job.
 * - E_PRECONDITION: something must happen first (a login, a commit, a build).
 * - E_TOOL_MISSING: git, gh or the registry CLI is not installed.
 * - E_DIRTY_TREE: uncommitted changes before an outward action.
 * - E_SECRETS_FOUND: possible secrets would be pushed or published.
 * - E_CHECK_FAILED: the registry's publish dry run failed.
 * - E_COOLDOWN: the 24-hour wait after a registry rate limit (E429) is still running.
 * - E_INTERNAL: an unexpected failure inside publish-pilot.
 */
export type ErrorCode =
  | "E_INPUT"
  | "E_NOT_FOUND"
  | "E_PRECONDITION"
  | "E_TOOL_MISSING"
  | "E_DIRTY_TREE"
  | "E_SECRETS_FOUND"
  | "E_CHECK_FAILED"
  | "E_COOLDOWN"
  | "E_INTERNAL";

/** Thrown for problems the user (or model) can fix; the message says how. */
export class UserError extends Error {
  readonly code: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(message: string, code: ErrorCode = "E_INPUT", details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

/** The compact JSON a tool returns for an error: `{"error":{"code","message"}}`, plus details when there are any. */
export function errorJson(error: unknown): { error: { code: ErrorCode; message: string; details?: Record<string, unknown> } } {
  if (error instanceof UserError) return { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } };
  return { error: { code: "E_INTERNAL", message: error instanceof Error ? error.message : String(error) } };
}
