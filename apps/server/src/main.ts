import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

const port = Number(process.env.DESK_PORT ?? 4311);
const { app, game, store, dataDir } = createApp({ port });
serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => {
  console.log(`Campaign desk: http://127.0.0.1:${port}`);
  console.log(`Campaign file: ${dataDir}`);
  game.resume();
});

// On Ctrl-C, let work in hand finish (a note being looked up, a chapter being folded), then close the file.
let closing = false;
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    if (closing) process.exit(1);
    closing = true;
    console.log("Finishing work in hand, then closing. Press Ctrl-C again to stop at once.");
    const done = () => {
      try {
        store.close();
      } finally {
        process.exit(0);
      }
    };
    void Promise.race([game.idle().then(() => game.settled()), new Promise((r) => setTimeout(r, 20000))]).then(done, done);
  });
}
