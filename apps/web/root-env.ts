import fs from "node:fs";
import path from "node:path";

/**
 * Loads the repo-root .env (shared with apps/db and apps/scraper) into process.env. Variables that
 * are already set win, so a real environment (deploy) overrides the file; a missing file is fine.
 */
export function loadRootEnv(): void {
  const file = path.resolve(__dirname, "../../.env");
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
