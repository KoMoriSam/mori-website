const TAB_STORAGE_KEY = "mori:announcements:tab";
const SCROLL_STORAGE_KEY = "mori:announcements:list-scroll";
const VALID_TABS = new Set(["active", "history", "scheduled"]);

let savedTab = "active";
let savedScroll = null;

const isPosition = (value) =>
  Boolean(value) &&
  Number.isFinite(value.left) &&
  value.left >= 0 &&
  Number.isFinite(value.top) &&
  value.top >= 0;

export function readAnnouncementTab() {
  if (import.meta.env.SSR) return savedTab;
  try {
    const raw = window.sessionStorage.getItem(TAB_STORAGE_KEY);
    if (raw && VALID_TABS.has(raw)) savedTab = raw;
  } catch {
    /* Storage can be unavailable; fall back to in-memory state. */
  }
  return savedTab;
}

export function rememberAnnouncementTab(tab) {
  if (!VALID_TABS.has(tab)) return;
  savedTab = tab;
  if (import.meta.env.SSR) return;
  try {
    window.sessionStorage.setItem(TAB_STORAGE_KEY, tab);
  } catch {
    /* Keep the selected tab in memory when storage is unavailable. */
  }
}

export function rememberAnnouncementListScroll(position) {
  if (!isPosition(position)) return;
  savedScroll = { left: position.left, top: position.top };
  if (import.meta.env.SSR) return;
  try {
    window.sessionStorage.setItem(
      SCROLL_STORAGE_KEY,
      JSON.stringify(savedScroll),
    );
  } catch {
    /* Keep the position in memory when storage is unavailable. */
  }
}

export function getAnnouncementListScroll() {
  if (savedScroll) return { ...savedScroll };
  if (import.meta.env.SSR) return null;
  try {
    const parsed = JSON.parse(
      window.sessionStorage.getItem(SCROLL_STORAGE_KEY) || "null",
    );
    if (isPosition(parsed)) {
      savedScroll = { left: parsed.left, top: parsed.top };
      return { ...savedScroll };
    }
  } catch {
    /* A fresh list visit starts at the top. */
  }
  return null;
}
