# publish-pilot-mcp

An MCP server that lets Claude(or any other agent) take a project from an empty folder to a published GitHub repo and npm, PyPI or crates.io package. It checks your tools, handles logins, scaffolds the project, runs checks, publishes and releases. You only do the sign-in, 2FA and approval clicks.ANDDDDD whats the difference between this mcp and other mcps(like windows mcp) those control ur pcs?
well this mcp would less likely to control ur whole pc to get the job done which means u can either publish multiple repos at the same time or use ur pc while Claude is doing the job*

[![npm](https://img.shields.io/npm/v/publish-pilot-mcp)](https://www.npmjs.com/package/publish-pilot-mcp)
[![CI](https://github.com/acus9345/publish-pilot-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/acus9345/publish-pilot-mcp/actions/workflows/ci.yml)

## Install

You need [Node.js](https://nodejs.org) 22 or newer. The server runs with `npx`, so it needs no separate install. To publish, you also need git, the GitHub CLI (`gh`) and your registry's CLI; `doctor` (below) shows what's missing, and Claude can install it for you.

**Claude Code** (macOS, Linux, WSL):

```sh
claude mcp add publish-pilot -- npx -y publish-pilot-mcp
```

On native Windows, `npx` is a `.cmd` script that MCP clients can't start directly, so wrap it in `cmd /c`:

```sh
claude mcp add publish-pilot -- cmd /c npx -y publish-pilot-mcp
```

**Claude Desktop**: open **Settings → Developer → Edit Config**. That opens `claude_desktop_config.json`, wherever your install keeps it. Add `publish-pilot` under `mcpServers`, keeping any servers already there, save, and restart Claude Desktop.

Windows:

```json
{
  "mcpServers": {
    "publish-pilot": {
      "command": "cmd",
      "args": ["/c", "npx", "-y", "publish-pilot-mcp"]
    }
  }
}
```

macOS and Linux:

```json
{
  "mcpServers": {
    "publish-pilot": {
      "command": "npx",
      "args": ["-y", "publish-pilot-mcp"]
    }
  }
}
```

Any other MCP client: run `npx -y publish-pilot-mcp` as a stdio server (`cmd /c npx -y publish-pilot-mcp` on Windows).

**Faster start (optional).** `npx` checks the registry every time the client starts the server, which adds about 0.7 s. A global install starts in about 0.2 s, but you update it yourself (`npm install -g publish-pilot-mcp@latest`):

```sh
npm install -g publish-pilot-mcp
npm root -g
```

Then point the client at `node` and the installed `dist/cli.js`, using the folder `npm root -g` printed. For example, on Windows:

```json
{
  "mcpServers": {
    "publish-pilot": {
      "command": "node",
      "args": ["C:\\Users\\you\\AppData\\Roaming\\npm\\node_modules\\publish-pilot-mcp\\dist\\cli.js"]
    }
  }
}
```

On macOS and Linux, `"command": "publish-pilot-mcp"` with no args also works.

## Quick start

1. Check that your machine is ready:

   ```sh
   npx -y publish-pilot-mcp doctor both npm
   ```

   This lists the tools that are installed or missing (git, gh, node/npm) and whether you are logged in to GitHub and npm.

2. Ask Claude, naming the folder to work in:

   > Use publish-pilot to make an npm package called my-tool in C:\code\my-tool that converts CSV to JSON, and publish it to both GitHub and npm.

   In Claude Code you can also run the built-in plan with `/mcp__publish-pilot__publish_project` (listed as `/publish-pilot:publish_project`).

Claude then works through the plan: preflight, scaffold, code and tests, quality checks, dry run, commit, GitHub repo, publish, trusted publishing, tag, release and a final install test. When it needs you, it sends a desktop notification and either opens the right page (the GitHub device-code login) or a terminal window where npm asks for your approval (npm login, publish and trusted-publisher setup).

## What you have to do yourself

The server never types passwords or 2FA codes and never clicks Authorize, Approve or Save. Expect to:

- Sign in to GitHub and click **Authorize** (only if `gh` is not logged in yet).
- Sign in to npm (only if `npm whoami` fails).
- Approve the first `npm publish` on npmjs.com (2FA).
- Approve the trusted-publisher link (`npm trust github`) with 2FA. If you prefer the website, open the package's **Settings → Trusted Publisher** page and fill in the values Claude gives you.

npm only shows its approval link in a real terminal. So on Windows and macOS these npm steps run in a visible PowerShell or Terminal window: if it says "Press ENTER to open in the browser", press Enter there and approve. On Linux they run under `script`, which gives npm a terminal, and the page opens in your browser.

npm can only add a trusted publisher to a package that already exists, so a brand-new package is published once from your machine and every later version from GitHub Actions.

After that, every release is a pushed `v*` tag. GitHub Actions publishes with OIDC, so no tokens are stored anywhere.

## Tools

| Tool | What it does |
| --- | --- |
| `preflight` | Checks git, gh, the registry CLI, your logins and your git identity. Starts no logins. |
| `install_tool` | Installs a missing tool with winget (Windows), brew (macOS) or apt (Linux). |
| `check_names` | Checks that the package and repo names are valid and free, and picks the best free alternative (for npm, `@you/name`). |
| `login` | Starts a browser login: `gh auth login --web` (returns the one-time code and URL), or `npm login --auth-type=web` in a terminal window. |
| `job_status` | Polls a running login or publish job: status, output, URLs and codes. |
| `scaffold_project` | Creates source, tests, README, LICENSE, CHANGELOG, .gitignore, manifest and workflows. Never overwrites files. With `target: "repo"` the README explains clone-and-build and the manifest blocks registry publishing. With `private: true`, CI runs on Ubuntu only. |
| `add_workflows` | Writes `ci.yml` and a `release.yml` that uses trusted publishing (OIDC), skips versions that already exist and creates a GitHub release from the CHANGELOG. `private: true` keeps CI on Ubuntu, because private repos pay for Actions minutes and Windows/macOS cost 2×/10×. |
| `run_checks` | Secret scan, then install, lint, typecheck, build and test (npm scripts, a Python `.venv` with pytest, or cargo). Skips the install when `node_modules` is up to date, runs lint and typecheck at the same time, and doesn't build twice when the test script builds. |
| `inspect_package` | Runs the publish dry run and lists the files that would ship, flagging junk and secrets. |
| `git_commit` | Runs `git init -b main` if needed and commits. Refuses if secrets would be committed. |
| `create_github_repo` | Gated. Runs `gh repo create <name> --public/--private --source . --push`, and warns when a private repo's CI would run on paid Windows/macOS minutes. If an earlier create was interrupted and left your repo empty, it connects the folder to that repo and pushes. |
| `publish_package` | Gated. Runs the registry's dry run, then `npm publish` (in a terminal window, for npm's 2FA approval), `twine upload` or `cargo publish` for the current version only. Skips versions that already exist, and waits 24 hours after a rate-limit error from any registry (`E_COOLDOWN`). `dryRun` checks without uploading (`twine check` for PyPI). |
| `setup_trusted_publishing` | Connects the package to `release.yml` (`npm trust github`, or the PyPI/crates.io settings page with the exact values). |
| `tag_and_release` | Gated. Tags `v<version>`, pushes the branch and tag in one atomic push, and creates the GitHub release from the CHANGELOG, unless `release.yml` already does that. |
| `watch_workflow` | Waits for the workflow run of the current commit (release by default) and returns the failing log if it fails. |
| `bump_version` | Bumps the patch, minor or major version and adds a CHANGELOG entry, or turns the "Unreleased" section into the new version. |
| `verify_install` | Installs from the real registry (or clones the repo, private ones included) into a new temp folder and runs your README steps one by one, stopping at the first that fails. |
| `notify` | Desktop notification. With `url`, also opens a page on github.com, npmjs.com, pypi.org or crates.io (other hosts are refused). |
| `run_command` | Runs a command in PowerShell (Windows) or sh. Destructive commands are refused. |

The `publish_project` prompt takes optional `target`, `name`, `description`, `registry`, `visibility`, `license`, `what` and `dir` arguments. Anything you leave out, Claude asks for before it starts.

## Safety

- `create_github_repo`, `tag_and_release` and `publish_package` are gated. Called without `confirm: true`, they do nothing and return `{"needsConfirm":true,"plan":[…]}` with the exact commands and the repo and visibility, the tag and commit, or the package and version. The `publish_project` prompt shows you that plan and waits for your yes before calling again with `confirm: true`.
- A gated step refuses uncommitted changes (unless `allowDirty: true`) and anything the secret scan finds, and `publish_package` runs the registry's dry run before it publishes.
- Every gated step that runs is logged as one JSON line (tool, arguments with secrets redacted, result and exit code) in `%LOCALAPPDATA%\publish-pilot\actions.log` on Windows, or `$XDG_STATE_HOME/publish-pilot/actions.log` (default `~/.local/state/publish-pilot/actions.log`) elsewhere. Set `PUBLISH_PILOT_LOG` to use another file.
- Errors are compact JSON with a stable code: `{"error":{"code":"E_DIRTY_TREE","message":"…"}}`. The codes are `E_INPUT`, `E_NOT_FOUND`, `E_PRECONDITION`, `E_TOOL_MISSING`, `E_DIRTY_TREE`, `E_SECRETS_FOUND`, `E_CHECK_FAILED`, `E_COOLDOWN` (the 24-hour wait after a rate limit) and `E_INTERNAL`.
- All command output is scanned, and tokens (GitHub, npm, PyPI, crates.io, AWS and others) are replaced with `***` before Claude sees them.
- Commits and publishes are blocked when `.env` files, private keys or tokens would be included.
- It never deletes, force-pushes or unpublishes anything, tags included. Failed releases are fixed with a new patch version instead. `run_command` refuses force-push, tag/repo/release deletion, `npm unpublish`, `cargo yank`, logout/token commands and recursive deletes.
- It only opens `https://` pages on github.com, npmjs.com, pypi.org and crates.io.

## Use as a library

```js
import { createServer } from "publish-pilot-mcp";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

await createServer().connect(new StdioServerTransport());
```

`preflight`, `scaffoldProject`, `releaseWorkflow`, `scanProject`, `checkPackageName` and other helpers are exported too, with TypeScript types.

## Build from source

```sh
git clone https://github.com/acus9345/publish-pilot-mcp.git
cd publish-pilot-mcp
npm install
npm test
node dist/cli.js --help
```

## Troubleshooting

- **`doctor` says a tool is MISSING**: ask Claude to run `install_tool`, or install it yourself (for example `winget install --id GitHub.cli -e`). Then restart your MCP client so it picks up the new PATH.
- **The server doesn't start on Windows (`spawn npx ENOENT`, `EINVAL` or "Connection closed")**: the config uses plain `npx`. Use the Windows form above (`cmd /c npx -y publish-pilot-mcp`) and restart the client. Claude Desktop writes each server's log to `mcp-server-<name>.log`; on Windows look in `%LOCALAPPDATA%\Claude\logs` or `%APPDATA%\Claude\logs`.
- **`npx publish-pilot-mcp` says the command isn't recognized**: you ran it inside the publish-pilot-mcp source folder, where npx runs the local copy. Run it from any other folder.
- **A publish fails with a rate limit** (npm `E429 rate limited exceeded`, or `429 Too Many Requests` from PyPI or crates.io): registries limit how many packages and versions one account can publish, and they don't say what the limit is. Nothing was published. **Don't retry soon: every failed attempt can extend the block.** `publish_package` records the failure in `~/.publish-pilot/rate-limits.json` and refuses to try again for 24 hours (`E_COOLDOWN`, unless called with `force`). Wait, or ask the registry to lift it (for npm, https://www.npmjs.com/support).
- **`setup_trusted_publishing` says npm is still processing**: a brand-new npm package shows only a `0.0.0-stage` placeholder for a minute or two after the first publish. Wait and call it again.
- **The npm approval link expired**: ask Claude to call `publish_package` again. Each call opens a fresh link, and versions that are already published are skipped.
- **The release workflow says the tag doesn't match the version**: the `v*` tag must equal the manifest version. Ask Claude to `bump_version`, commit, and tag the new version. Old tags are never moved.
- **`npm publish` from Actions fails with 404 or 401**: trusted publishing isn't set up for this repo and `release.yml` yet. Run `setup_trusted_publishing` (the package must already exist on npm).

## License

[MIT](LICENSE)
