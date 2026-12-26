import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";

const port = Number(process.env.DESK_PORT ?? 4311);
const { app, game, dataDir } = createApp({ port });
serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => {
  console.log(`Campaign desk: http://127.0.0.1:${port}`);
  console.log(`Campaign file: ${dataDir}`);
  game.resume();
});
