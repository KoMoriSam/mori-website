import { getPlayerProgress } from "./avalon/utils/player-progress.js";

export const GAMES = [
  {
    id: "fogport",
    path: "/games/fogport",
    name: "fogport",
    icon: "ri-building-2-line",
    cover: "/assets/images/games/fogport/cover.webp",
    titleKey: "fogport.title",
    descriptionKey: "fogport.description",
    minPlayers: 2,
    maxPlayers: 4,
    metadata: [{ icon: "ri-route-line", labelKey: "fogport.genre" }],
  },
  {
    id: "avalon",
    path: "/games/avalon",
    name: "avalon",
    icon: "ri-sword-line",
    cover: "/assets/images/games/avalon/cover.webp",
    titleKey: "avalon.title",
    descriptionKey: "avalon.description",
    playerProgress: getPlayerProgress,
    fullscreenPhases: ["opening", "night"],
    minPlayers: 5,
    maxPlayers: 10,
    metadata: [{ icon: "ri-spy-line", labelKey: "avalon.genre" }],
  },
];

export const findGame = (id) => GAMES.find((game) => game.id === id);
export const findRouteGame = (name) => GAMES.find((game) => game.name === name);
