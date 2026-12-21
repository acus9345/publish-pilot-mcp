import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Keep test runs out of the user's real action log.
  test: { include: ["test/**/*.test.ts"], testTimeout: 60_000, env: { PUBLISH_PILOT_LOG: join(tmpdir(), "publish-pilot-test-actions.log") } },
});
