/**
 * A GET that connects to one given address and no other. The researcher's tools check the
 * address a name resolves to before they open a page; this makes the connection go to that same
 * address, so the name cannot answer differently a moment later. The name in the URL is still
 * what the certificate is checked against and what the server is told in the Host header.
 *
 * It does not go through an HTTP proxy. Where the app is run behind one, this is not used and the
 * proxy resolves the name itself (see "what is not covered" in tools.ts).
 */
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import type { IncomingMessage, ClientRequest } from "node:http";
import type { PinnedFetchLike } from "./tools.js";

type LookupCallback = (err: Error | null, address: string | Array<{ address: string; family: number }>, family?: number) => void;

/** A resolver for a socket that answers every name with the one address given. */
export function pinnedLookup(address: string) {
  const family = isIP(address);
  return (_host: string, options: unknown, callback?: LookupCallback): void => {
    const cb = (typeof options === "function" ? options : callback) as LookupCallback;
    const all = typeof options === "object" && options !== null && (options as { all?: boolean }).all === true;
    if (family === 0) cb(new Error(`"${address}" is not an address.`), all ? [] : "", 0);
    else if (all) cb(null, [{ address, family }]);
    else cb(null, address, family);
  };
}

export type RequestLike = (options: RequestOptions, onResponse: (res: IncomingMessage) => void) => ClientRequest;

/** `request` is a seam for tests; it defaults to node:https. */
export function createPinnedFetch(request: RequestLike = httpsRequest): PinnedFetchLike {
  return (url, address, init) =>
    new Promise<Response>((resolve, reject) => {
      let u: URL;
      try {
        u = new URL(url);
      } catch {
        reject(new Error("That is not a web address."));
        return;
      }
      if (u.protocol !== "https:") {
        reject(new Error("Only https addresses can be opened."));
        return;
      }
      const host = u.hostname.replace(/^\[|\]$/g, "");
      const req = request(
        {
          method: "GET",
          protocol: "https:",
          host,
          servername: isIP(host) ? undefined : host,
          port: u.port || 443,
          path: `${u.pathname}${u.search}`,
          // No Accept-Encoding is sent, so the body arrives as it is.
          headers: { ...(init?.headers ?? {}), Host: u.host },
          lookup: pinnedLookup(address) as RequestOptions["lookup"],
          agent: false,
          ...(init?.signal ? { signal: init.signal } : {}),
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status < 200 || status > 599) {
            res.destroy();
            reject(new Error(`HTTP ${status}`));
            return;
          }
          const headers = new Headers();
          for (const [name, value] of Object.entries(res.headers)) {
            if (value === undefined) continue;
            for (const v of Array.isArray(value) ? value : [value]) headers.append(name, v);
          }
          const empty = status === 204 || status === 205 || status === 304;
          if (empty) res.resume();
          resolve(new Response(empty ? null : (Readable.toWeb(res) as unknown as ReadableStream<Uint8Array>), { status, headers }));
        },
      );
      req.on("error", (e) => reject(init?.signal?.aborted ? (init.signal.reason ?? e) : e));
      req.end();
    });
}
