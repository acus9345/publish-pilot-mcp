import { describe, expect, it } from "vitest";
import { checkCommand, isAllowedUrl } from "../src/guard.js";

describe("checkCommand", () => {
  it.each([
    "git push --force origin main",
    "git push -f",
    "git push origin --delete v0.1.0",
    "git push origin :v0.1.0",
    "git tag -d v0.1.0",
    "npm unpublish my-pkg@0.1.0",
    "gh repo delete owner/repo --yes",
    "gh release delete v1.0.0",
    "gh auth token",
    "cargo yank --version 0.1.0",
    "rm -rf /",
    "Remove-Item -Recurse -Force C:\\stuff",
    "git push origin +main",
    'git push origin "+main:main"',
    "git push -uf origin main",
    "git push -d origin v0.1.0",
    "git push --mirror",
    "git -C repo push --force",
    'git -c user.name="A B" push -f',
    "git -C repo tag -d v0.1.0",
    "git --no-pager branch -D old",
    "rm -r -f /",
    "rm --recursive --force ~",
  ])("refuses %s", (command) => {
    expect(checkCommand(command)).toMatch(/Refused/);
  });

  it.each(["git push origin main", "git push origin v0.1.0", "npm publish --access public", "gh repo create x --public --source . --push", "npm test", "", "git push -u origin feature/x+y", "git push && node --test -d", "git -C repo status", "git branch -d merged", "rm -r dist"])(
    "allows %s",
    (command) => {
      expect(checkCommand(command)).toBeNull();
    },
  );
});

it("checkCommand answers at once on repeated options", () => {
  const start = performance.now();
  checkCommand(`git ${"-c ".repeat(200)}`);
  expect(performance.now() - start).toBeLessThan(500);
});

describe("isAllowedUrl", () => {
  it.each(["https://github.com/login/device", "https://www.npmjs.com/auth/cli/abc", "https://pypi.org/manage/account/publishing/", "https://crates.io/settings/tokens"])(
    "allows %s",
    (url) => expect(isAllowedUrl(url)).toBe(true),
  );

  it.each(["http://github.com", "https://github.com.evil.example", "https://evilgithub.com", "javascript:alert(1)", "not a url", ""])("refuses %s", (url) =>
    expect(isAllowedUrl(url)).toBe(false),
  );
});
