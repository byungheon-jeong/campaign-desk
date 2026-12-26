/**
 * API keys. On a Mac they live in the login Keychain; elsewhere in a file only the user can read.
 * An environment variable always wins. Keys never go into the database, logs or the browser.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProviderId } from "@desk/contracts";

const SERVICE = "campaign-desk";
const ENV: Record<string, string> = { anthropic: "ANTHROPIC_API_KEY", openrouter: "OPENROUTER_API_KEY", custom: "DESK_CUSTOM_API_KEY" };

export type KeyStore = { get(p: ProviderId): string | undefined; set(p: ProviderId, key: string): void; has(p: ProviderId): boolean };

export function createKeyStore(dataDir: string, platform = process.platform): KeyStore {
  const file = join(dataDir, "keys.json");
  const cache = new Map<string, string | undefined>();
  const readFile = (): Record<string, string> => {
    try {
      return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, string>) : {};
    } catch {
      return {};
    }
  };
  const lookup = (p: ProviderId): string | undefined => {
    const fromEnv = ENV[p] ? process.env[ENV[p]!] : undefined;
    if (fromEnv) return fromEnv;
    if (platform === "darwin") {
      try {
        return execFileSync("security", ["find-generic-password", "-s", SERVICE, "-a", p, "-w"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined;
      } catch {
        return undefined;
      }
    }
    return readFile()[p] || undefined;
  };
  return {
    get(p) {
      if (p === "fake") return undefined;
      if (!cache.has(p)) cache.set(p, lookup(p));
      return cache.get(p);
    },
    has(p) {
      return p === "fake" ? true : Boolean(this.get(p));
    },
    set(p, key) {
      if (p === "fake") return;
      const k = key.trim();
      if (!k) throw new Error("The key is empty.");
      if (platform === "darwin") {
        try {
          execFileSync("security", ["add-generic-password", "-U", "-s", SERVICE, "-a", p, "-w", k], { stdio: "ignore" });
        } catch {
          // Never pass the underlying error on: it would repeat the key.
          throw new Error("The Keychain refused to store the key.");
        }
      } else {
        const all = readFile();
        all[p] = k;
        writeFileSync(file, JSON.stringify(all), { mode: 0o600 });
        chmodSync(file, 0o600);
      }
      cache.set(p, k);
    },
  };
}
