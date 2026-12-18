// Preview-mode build. The empty Supabase variables win over .env.local (Next
// does not override variables that are already set), and setting them here
// works on any shell.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const { status } = spawnSync(process.execPath, [next, "build"], {
  stdio: "inherit",
  env: {
    ...process.env,
    NOTICAS_PREVIEW: "1",
    NEXT_PUBLIC_SUPABASE_URL: "",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "",
    SUPABASE_SERVICE_ROLE_KEY: "",
  },
});
process.exit(status ?? 1);
