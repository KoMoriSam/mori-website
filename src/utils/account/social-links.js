const SOCIAL_ICON_RULES = [
  [/^(?:www\.)?github\.com$/i, "ri-github-fill"],
  [/^(?:www\.)?(?:x\.com|twitter\.com)$/i, "ri-twitter-x-line"],
  [/^(?:www\.|space\.)?(?:bilibili\.com|b23\.tv)$/i, "ri-bilibili-line"],
  [/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)$/i, "ri-youtube-line"],
  [/^(?:t\.me|telegram\.me)$/i, "ri-telegram-2-line"],
  [/^(?:www\.)?bsky\.app$/i, "ri-bluesky-line"],
  [/^(?:www\.)?zhihu\.com$/i, "ri-zhihu-line"],
  [/^(?:www\.)?weibo\.com$/i, "ri-weibo-line"],
  [/^(?:www\.)?instagram\.com$/i, "ri-instagram-line"],
  [/^(?:www\.)?(?:discord\.gg|discord\.com)$/i, "ri-discord-line"],
  [/^(?:www\.)?linkedin\.com$/i, "ri-linkedin-box-line"],
  [/(?:^|\.)(?:mastodon|mstdn)\./i, "ri-mastodon-line"],
];

export function resolveSocialLinkIcon(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return "ri-links-line";
  try {
    const { hostname } = new URL(rawUrl.trim());
    for (const [pattern, icon] of SOCIAL_ICON_RULES) {
      if (pattern.test(hostname)) return icon;
    }
  } catch {
    return "ri-links-line";
  }
  return "ri-links-line";
}
