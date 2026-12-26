/** Light or dark, following the reader's machine. */
import { useSyncExternalStore } from "react";

const darkQuery = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null);
export function useTheme(): "light" | "dark" {
  return useSyncExternalStore(
    (changed) => {
      const q = darkQuery();
      q?.addEventListener("change", changed);
      return () => q?.removeEventListener("change", changed);
    },
    () => (darkQuery()?.matches ? "dark" : "light"),
    () => "light",
  );
}
