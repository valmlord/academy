import path from "node:path";
import { createDb } from "@academy/db";
import { betterAuth } from "better-auth";
import { createAuthLog } from "../lib/auth/logger";
import { createAuthOptions } from "../lib/auth/options";
import { loadRootEnv } from "../lib/root-env.ts";
import { seedUser } from "../lib/seed";
import { runSeed } from "../lib/seed-cli";

// `pnpm seed`: creates, repairs or re-keys the owner from SEED_EMAIL / SEED_PASSWORD (README "Web
// app"). It never imports lib/auth/index.ts or lib/session.ts: their server-only marker throws here.

// The repository keeps one root .env; a variable already set in the shell wins over the file.
// ACADEMY_SKIP_ROOT_ENV=1 skips the file for isolated runs (lib/root-env.ts).
loadRootEnv({
  env: process.env,
  file: path.join(import.meta.dirname, "../../../.env"),
  log: (line) => console.error(line),
});

process.exitCode = await runSeed({
  env: process.env,
  createDb: (url) => createDb(url),
  seed: async ({ db, secret }, input) => {
    const log = createAuthLog((line) => console.error(line));
    // seedUser uses only Better Auth's internal adapter and password hasher and handles no request, so the
    // hosts, origins and cookies a public origin changes never apply here, and no mail or account delete can
    // start: the sender and the file cleanup below are never called.
    const auth = betterAuth(
      createAuthOptions({
        db,
        secret,
        log,
        publicOrigin: null,
        mail: { send: async () => {} },
        accountFiles: {
          removeBeforeDelete: async () => false,
          removeTranscriptsAfterDelete: async () => {},
        },
      }),
    );
    return seedUser(await auth.$context, input);
  },
  log: (line) => console.log(line),
});
