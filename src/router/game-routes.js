import { GAMES } from "@/features/games/catalog";

const GAME_COMPONENTS = {
  fogport: () => import("@/features/games/views/Fogport.vue"),
  avalon: () => import("@/features/games/views/Avalon.vue"),
};

export const gameRoutes = GAMES.map((game) => ({
  path: game.path,
  name: game.name,
  component: GAME_COMPONENTS[game.id],
  meta: {
    navName: "games",
    moduleId: game.id,
    gameType: game.id,
    hideToTop: true,
    localeGroups: ["games", game.id],
  },
}));
