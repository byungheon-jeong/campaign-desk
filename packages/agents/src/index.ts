/**
 * @desk/agents: the swappable game master.
 *
 * The leak barrier is in the file layout. `player/` holds the roles that speak to the player
 * (interpret, narrate, ask) and may import only the player's view. `truth/` holds the roles
 * that see the hidden record (referee, reveal). Nothing in `player/` imports from `truth/`.
 */
export { createGameMaster, testConnection } from "./game-master.js";
export { createFakeGameMaster } from "./fake.js";
export { DEFAULT_SETTINGS } from "./settings.js";
