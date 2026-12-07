export const adminNavigation = [
  { label: "dashboardGroup", items: [{ name: "admin", label: "overview", icon: "ri-dashboard-line" }] },
  { label: "operationsGroup", items: [
    { name: "admin-announcements", section: "announcements", icon: "ri-megaphone-line" },
    { name: "admin-site-config", section: "site-config", icon: "ri-settings-3-line", capability: "admin.siteConfig" },
    { name: "admin-comments", section: "comments", icon: "ri-discuss-line" },
    { name: "admin-games", section: "games", icon: "ri-gamepad-line" },
  ] },
  { label: "insightsGroup", items: [
    { name: "admin-users", section: "users", icon: "ri-team-line" },
    { name: "admin-analytics", section: "analytics", icon: "ri-bar-chart-box-line" },
  ] },
  { label: "systemGroup", items: [
    { name: "admin-system", section: "system", icon: "ri-cpu-line", capability: "admin.system" },
    { name: "admin-audit", section: "audit", icon: "ri-shield-check-line" },
  ] },
  { label: "publicGroup", items: [
    { name: "announcements", label: "publicAnnouncements", icon: "ri-external-link-line" },
    { name: "home", label: "home", icon: "ri-home-4-line" },
  ] },
];
export const adminRouteCapabilities = Object.fromEntries(
  adminNavigation.flatMap(({ items }) => items).filter((item) => item.capability).map((item) => [item.name, item.capability]),
);
export const adminLabel = (item) => item.section ? "admin.sections." + item.section : "admin." + item.label;
export const newAnnouncementRoute = { name: "admin-announcements", query: { create: "1" } };
