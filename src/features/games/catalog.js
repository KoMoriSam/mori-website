import { getPlayerProgress } from "./avalon/utils/player-progress.js";

// 通用桌游人数分档：按区间重叠动态匹配任意游戏的 [minPlayers, maxPlayers]。
export const GAME_PLAYER_TIERS = Object.freeze([
  { id: "players:solo", min: 1, max: 1, labelKey: "games.playerTiers.solo" },
  { id: "players:duo", min: 2, max: 2, labelKey: "games.playerTiers.duo" },
  { id: "players:small", min: 3, max: 4, labelKey: "games.playerTiers.small" },
  {
    id: "players:medium",
    min: 5,
    max: 6,
    labelKey: "games.playerTiers.medium",
  },
  {
    id: "players:party",
    min: 7,
    max: Number.POSITIVE_INFINITY,
    labelKey: "games.playerTiers.party",
  },
]);

export const GAME_GENRE_LABEL_KEYS = Object.freeze({
  strategy: "games.filterTags.strategy",
  economic: "games.filterTags.economic",
  deduction: "games.filterTags.deduction",
  party: "games.filterTags.party",
});

export const getGamePlayerTiers = (game) =>
  GAME_PLAYER_TIERS.filter(
    (tier) => game.minPlayers <= tier.max && game.maxPlayers >= tier.min,
  ).map((tier) => tier.id);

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
    genres: ["strategy", "economic"],
    searchKeywords: [
      "Fogport",
      "Brass",
      "运河",
      "铁路",
      "产业",
      "经济",
      "网络建设",
      "策略",
      "桌游",
    ],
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
    genres: ["deduction", "party"],
    searchKeywords: [
      "Avalon",
      "Merlin",
      "梅林",
      "阿瓦隆",
      "推理",
      "身份",
      "阵营",
      "派西维尔",
      "莫甘娜",
      "桌游",
    ],
  },
];

export const findGame = (id) => GAMES.find((game) => game.id === id);
export const findRouteGame = (name) => GAMES.find((game) => game.name === name);
