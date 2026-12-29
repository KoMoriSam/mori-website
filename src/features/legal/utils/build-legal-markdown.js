export const LEGAL_UPDATED_AT = "2026-12-24";

const STORAGE_ROWS = [
  {
    key: "`__Host-mori-session`",
    typeKey: "legal.privacy.storageTable.types.httpOnlyCookie",
    categoryKey: "legal.privacy.storageTable.categories.essential",
    purposeKey: "legal.privacy.storageTable.rows.session",
    syncKey: "legal.privacy.storageTable.sync.deviceOnly",
    retentionKey: "legal.privacy.storageTable.retention.days30",
  },
  {
    key: "`__Host-mori-center`",
    typeKey: "legal.privacy.storageTable.types.httpOnlyCookie",
    categoryKey: "legal.privacy.storageTable.categories.essential",
    purposeKey: "legal.privacy.storageTable.rows.center",
    syncKey: "legal.privacy.storageTable.sync.deviceOnly",
    retentionKey: "legal.privacy.storageTable.retention.days30",
  },
  {
    key: "`__Host-mori-flow` / `__Host-mori-oauth` / `__Host-mori-pending`",
    typeKey: "legal.privacy.storageTable.types.httpOnlyCookie",
    categoryKey: "legal.privacy.storageTable.categories.essential",
    purposeKey: "legal.privacy.storageTable.rows.authFlows",
    syncKey: "legal.privacy.storageTable.sync.deviceOnly",
    retentionKey: "legal.privacy.storageTable.retention.shortLived",
  },
  {
    key: "`mori:cookie-consent`",
    typeKey: "legal.privacy.storageTable.types.localStorage",
    categoryKey: "legal.privacy.storageTable.categories.essential",
    purposeKey: "legal.privacy.storageTable.rows.cookieConsent",
    syncKey: "legal.privacy.storageTable.sync.analyticsConsentSync",
    retentionKey: "legal.privacy.storageTable.retention.untilCleared",
  },
  {
    key: "`mori:preference-sync`",
    typeKey: "legal.privacy.storageTable.types.localStorage",
    categoryKey: "legal.privacy.storageTable.categories.essential",
    purposeKey: "legal.privacy.storageTable.rows.preferenceSync",
    syncKey: "legal.privacy.storageTable.sync.deviceOnly",
    retentionKey: "legal.privacy.storageTable.retention.untilCleared",
  },
  {
    key: "`GLOBAL_INFO` / `READER_SETTINGS` / `mori:comments:monospace` / `games:audio-enabled` / `mori:games:profile-source` / `mori:sinhala-*` / `mori:admin:sidebar-collapsed`",
    typeKey: "legal.privacy.storageTable.types.localStorage",
    categoryKey: "legal.privacy.storageTable.categories.functional",
    purposeKey: "legal.privacy.storageTable.rows.syncedPreferences",
    syncKey: "legal.privacy.storageTable.sync.cloudSyncable",
    retentionKey: "legal.privacy.storageTable.retention.untilCleared",
  },
  {
    key: "`READING_STATE` / `ANNOUNCEMENT_STATE_V1`",
    typeKey: "legal.privacy.storageTable.types.localStorage",
    categoryKey: "legal.privacy.storageTable.categories.functional",
    purposeKey: "legal.privacy.storageTable.rows.syncedActivity",
    syncKey: "legal.privacy.storageTable.sync.cloudSyncable",
    retentionKey: "legal.privacy.storageTable.retention.untilCleared",
  },
  {
    key: "`mori:games:room:*` / `mori:games:last:*` / `mori:avalon:notes:*`",
    typeKey: "legal.privacy.storageTable.types.localAndSession",
    categoryKey: "legal.privacy.storageTable.categories.functional",
    purposeKey: "legal.privacy.storageTable.rows.syncedGames",
    syncKey: "legal.privacy.storageTable.sync.cloudSyncable",
    retentionKey: "legal.privacy.storageTable.retention.hours24",
  },
  {
    key: "`READING_STATE` (cache) / `mori:top-banner-dismissed` / `mori:image-retry` / `mori:image-dims` / drafts / return & scroll state",
    typeKey: "legal.privacy.storageTable.types.localAndSession",
    categoryKey: "legal.privacy.storageTable.categories.functional",
    purposeKey: "legal.privacy.storageTable.rows.sessionTransient",
    syncKey: "legal.privacy.storageTable.sync.deviceOnly",
    retentionKey: "legal.privacy.storageTable.retention.browserTabOrCleared",
  },
  {
    key: "`ANALYTICS_SESSION_V1`",
    typeKey: "legal.privacy.storageTable.types.localStorage",
    categoryKey: "legal.privacy.storageTable.categories.analyticsOptIn",
    purposeKey: "legal.privacy.storageTable.rows.analyticsSession",
    syncKey: "legal.privacy.storageTable.sync.idLocalOnly",
    retentionKey: "legal.privacy.storageTable.retention.idle30m",
  },
];

const THIRD_PARTY_ROWS = [
  {
    provider: "Cloudflare",
    purposeKey: "legal.privacy.thirdPartyTable.rows.cloudflare.purpose",
    dataKey: "legal.privacy.thirdPartyTable.rows.cloudflare.data",
  },
  {
    provider: "GitHub",
    purposeKey: "legal.privacy.thirdPartyTable.rows.github.purpose",
    dataKey: "legal.privacy.thirdPartyTable.rows.github.data",
  },
  {
    provider: "Resend",
    purposeKey: "legal.privacy.thirdPartyTable.rows.resend.purpose",
    dataKey: "legal.privacy.thirdPartyTable.rows.resend.data",
  },
  {
    provider: "Google / Discord / Apple / Microsoft / QQ / WeChat",
    purposeKey: "legal.privacy.thirdPartyTable.rows.oauthProviders.purpose",
    dataKey: "legal.privacy.thirdPartyTable.rows.oauthProviders.data",
  },
  {
    provider: "ZeoSeven Fonts",
    purposeKey: "legal.privacy.thirdPartyTable.rows.zeoseven.purpose",
    dataKey: "legal.privacy.thirdPartyTable.rows.zeoseven.data",
  },
  {
    provider: "Pixabay",
    purposeKey: "legal.privacy.thirdPartyTable.rows.pixabay.purpose",
    dataKey: "legal.privacy.thirdPartyTable.rows.pixabay.data",
  },
  {
    provider: "list.mczfw.com",
    purposeKey: "legal.privacy.thirdPartyTable.rows.mczfw.purpose",
    dataKey: "legal.privacy.thirdPartyTable.rows.mczfw.data",
  },
  {
    provider: "favicone.com",
    purposeKey: "legal.privacy.thirdPartyTable.rows.favicone.purpose",
    dataKey: "legal.privacy.thirdPartyTable.rows.favicone.data",
  },
];

function escapeHtml(text) {
  return String(text)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeTableCell(text) {
  return String(text).replaceAll("|", "\\|").replace(/\r?\n/g, " ");
}

function heading(id, title) {
  return `<h2 id="${id}" class="scroll-mt-(--navbar-scroll-offset)">${escapeHtml(title)}</h2>`;
}

function bulletItems(t, items) {
  const colon = t("legal.common.colon");
  return items
    .map(
      ({ labelKey, textKey }) =>
        `- **${t(labelKey)}**${colon}${t(textKey)}`,
    )
    .join("\n");
}

function markdownTable(headers, rows) {
  const headerLine = `| ${headers.map(escapeTableCell).join(" | ")} |`;
  const dividerLine = `| ${headers.map(() => "---").join(" | ")} |`;
  const bodyLines = rows.map(
    (cells) => `| ${cells.map(escapeTableCell).join(" | ")} |`,
  );
  return [headerLine, dividerLine, ...bodyLines].join("\n");
}

function emailLinksList(links) {
  const valid = links.filter((item) => item.href && item.address);
  if (!valid.length) return "";
  return valid
    .map(({ label, address, href }) => `- ${label}: [${address}](${href})`)
    .join("\n");
}

export function buildPrivacyMarkdown({ t, locale, contacts = [] }) {
  const blocks = [];

  if (locale !== "zh-CN") {
    blocks.push(`> [!NOTE]\n> ${t("legal.common.governingLanguageNotice")}`);
  }

  blocks.push(
    heading("overview", t("legal.privacy.sections.overview.title")),
    t("legal.privacy.sections.overview.p1"),
    ...(locale === "zh-CN" ? [t("legal.privacy.sections.overview.p2")] : []),
  );

  blocks.push(
    heading("data-collected", t("legal.privacy.sections.dataCollected.title")),
    t("legal.privacy.sections.dataCollected.intro"),
    bulletItems(t, [
      {
        labelKey: "legal.privacy.sections.dataCollected.items.account.label",
        textKey: "legal.privacy.sections.dataCollected.items.account.text",
      },
      {
        labelKey:
          "legal.privacy.sections.dataCollected.items.cloudPreferences.label",
        textKey:
          "legal.privacy.sections.dataCollected.items.cloudPreferences.text",
      },
      {
        labelKey:
          "legal.privacy.sections.dataCollected.items.sessionsSecurity.label",
        textKey:
          "legal.privacy.sections.dataCollected.items.sessionsSecurity.text",
      },
      {
        labelKey: "legal.privacy.sections.dataCollected.items.comments.label",
        textKey: "legal.privacy.sections.dataCollected.items.comments.text",
      },
      {
        labelKey: "legal.privacy.sections.dataCollected.items.games.label",
        textKey: "legal.privacy.sections.dataCollected.items.games.text",
      },
      {
        labelKey: "legal.privacy.sections.dataCollected.items.localTools.label",
        textKey: "legal.privacy.sections.dataCollected.items.localTools.text",
      },
      {
        labelKey: "legal.privacy.sections.dataCollected.items.analytics.label",
        textKey: "legal.privacy.sections.dataCollected.items.analytics.text",
      },
    ]),
  );

  blocks.push(
    heading(
      "cookies-storage",
      t("legal.privacy.sections.cookiesStorage.title"),
    ),
    t("legal.privacy.sections.cookiesStorage.intro"),
    markdownTable(
      [
        t("legal.privacy.storageTable.headers.key"),
        t("legal.privacy.storageTable.headers.type"),
        t("legal.privacy.storageTable.headers.category"),
        t("legal.privacy.storageTable.headers.purpose"),
        t("legal.privacy.storageTable.headers.sync"),
        t("legal.privacy.storageTable.headers.retention"),
      ],
      STORAGE_ROWS.map((row) => [
        row.key,
        t(row.typeKey),
        t(row.categoryKey),
        t(row.purposeKey),
        t(row.syncKey),
        t(row.retentionKey),
      ]),
    ),
    t("legal.privacy.sections.cookiesStorage.cloudNote"),
  );

  blocks.push(
    heading("third-parties", t("legal.privacy.sections.thirdParties.title")),
    t("legal.privacy.sections.thirdParties.intro"),
    markdownTable(
      [
        t("legal.privacy.thirdPartyTable.headers.provider"),
        t("legal.privacy.thirdPartyTable.headers.purpose"),
        t("legal.privacy.thirdPartyTable.headers.data"),
      ],
      THIRD_PARTY_ROWS.map((row) => [
        row.provider,
        t(row.purposeKey),
        t(row.dataKey),
      ]),
    ),
    t("legal.privacy.sections.thirdParties.crossBorder"),
  );

  blocks.push(
    heading(
      "retention-security",
      t("legal.privacy.sections.retentionSecurity.title"),
    ),
    t("legal.privacy.sections.retentionSecurity.intro"),
    bulletItems(t, [
      {
        labelKey:
          "legal.privacy.sections.retentionSecurity.items.retention.label",
        textKey:
          "legal.privacy.sections.retentionSecurity.items.retention.text",
      },
      {
        labelKey:
          "legal.privacy.sections.retentionSecurity.items.security.label",
        textKey: "legal.privacy.sections.retentionSecurity.items.security.text",
      },
    ]),
  );

  blocks.push(
    heading("your-rights", t("legal.privacy.sections.yourRights.title")),
    t("legal.privacy.sections.yourRights.intro"),
    bulletItems(t, [
      {
        labelKey: "legal.privacy.sections.yourRights.items.accessEdit.label",
        textKey: "legal.privacy.sections.yourRights.items.accessEdit.text",
      },
      {
        labelKey: "legal.privacy.sections.yourRights.items.exportBackup.label",
        textKey: "legal.privacy.sections.yourRights.items.exportBackup.text",
      },
      {
        labelKey: "legal.privacy.sections.yourRights.items.syncAnalytics.label",
        textKey: "legal.privacy.sections.yourRights.items.syncAnalytics.text",
      },
      {
        labelKey:
          "legal.privacy.sections.yourRights.items.localClearSessions.label",
        textKey:
          "legal.privacy.sections.yourRights.items.localClearSessions.text",
      },
      {
        labelKey: "legal.privacy.sections.yourRights.items.deleteAccount.label",
        textKey: "legal.privacy.sections.yourRights.items.deleteAccount.text",
      },
    ]),
  );

  const contactList = emailLinksList(contacts);
  blocks.push(
    heading(
      "updates-contact",
      t("legal.privacy.sections.updatesContact.title"),
    ),
    t("legal.privacy.sections.updatesContact.minors"),
    t("legal.privacy.sections.updatesContact.changes"),
    t("legal.privacy.sections.updatesContact.contact"),
    ...(contactList ? [contactList] : []),
  );

  return blocks.join("\n\n");
}

export function buildTermsMarkdown({ t, locale, contacts = [] }) {
  const blocks = [];

  if (locale !== "zh-CN") {
    blocks.push(`> [!NOTE]\n> ${t("legal.common.governingLanguageNotice")}`);
  }

  blocks.push(
    heading("acceptance", t("legal.terms.sections.acceptance.title")),
    t("legal.terms.sections.acceptance.p1"),
    ...(locale === "zh-CN" ? [t("legal.terms.sections.acceptance.p2")] : []),
  );

  blocks.push(
    heading("services", t("legal.terms.sections.services.title")),
    t("legal.terms.sections.services.p1"),
    t("legal.terms.sections.services.p2"),
  );

  blocks.push(
    heading("accounts", t("legal.terms.sections.accounts.title")),
    t("legal.terms.sections.accounts.intro"),
    bulletItems(t, [
      {
        labelKey: "legal.terms.sections.accounts.items.registration.label",
        textKey: "legal.terms.sections.accounts.items.registration.text",
      },
      {
        labelKey: "legal.terms.sections.accounts.items.usernameUid.label",
        textKey: "legal.terms.sections.accounts.items.usernameUid.text",
      },
      {
        labelKey: "legal.terms.sections.accounts.items.accessControl.label",
        textKey: "legal.terms.sections.accounts.items.accessControl.text",
      },
      {
        labelKey:
          "legal.terms.sections.accounts.items.securityResponsibility.label",
        textKey:
          "legal.terms.sections.accounts.items.securityResponsibility.text",
      },
    ]),
  );

  blocks.push(
    heading("conduct", t("legal.terms.sections.conduct.title")),
    t("legal.terms.sections.conduct.intro"),
    bulletItems(t, [
      {
        labelKey: "legal.terms.sections.conduct.items.comments.label",
        textKey: "legal.terms.sections.conduct.items.comments.text",
      },
      {
        labelKey: "legal.terms.sections.conduct.items.games.label",
        textKey: "legal.terms.sections.conduct.items.games.text",
      },
      {
        labelKey: "legal.terms.sections.conduct.items.technicalAbuse.label",
        textKey: "legal.terms.sections.conduct.items.technicalAbuse.text",
      },
    ]),
  );

  blocks.push(
    heading("moderation", t("legal.terms.sections.moderation.title")),
    t("legal.terms.sections.moderation.intro"),
    bulletItems(t, [
      {
        labelKey: "legal.terms.sections.moderation.items.restrictions.label",
        textKey: "legal.terms.sections.moderation.items.restrictions.text",
      },
      {
        labelKey: "legal.terms.sections.moderation.items.appeal.label",
        textKey: "legal.terms.sections.moderation.items.appeal.text",
      },
      {
        labelKey: "legal.terms.sections.moderation.items.selfDeletion.label",
        textKey: "legal.terms.sections.moderation.items.selfDeletion.text",
      },
    ]),
  );

  blocks.push(
    heading(
      "intellectual-property",
      t("legal.terms.sections.intellectualProperty.title"),
    ),
    t("legal.terms.sections.intellectualProperty.intro"),
    bulletItems(t, [
      {
        labelKey:
          "legal.terms.sections.intellectualProperty.items.sourceCode.label",
        textKey:
          "legal.terms.sections.intellectualProperty.items.sourceCode.text",
      },
      {
        labelKey:
          "legal.terms.sections.intellectualProperty.items.blogContent.label",
        textKey:
          "legal.terms.sections.intellectualProperty.items.blogContent.text",
      },
      {
        labelKey:
          "legal.terms.sections.intellectualProperty.items.novelAndMedia.label",
        textKey:
          "legal.terms.sections.intellectualProperty.items.novelAndMedia.text",
      },
      {
        labelKey:
          "legal.terms.sections.intellectualProperty.items.thirdParty.label",
        textKey:
          "legal.terms.sections.intellectualProperty.items.thirdParty.text",
      },
      {
        labelKey:
          "legal.terms.sections.intellectualProperty.items.userContent.label",
        textKey:
          "legal.terms.sections.intellectualProperty.items.userContent.text",
      },
    ]),
  );

  blocks.push(
    heading(
      "tools-third-party",
      t("legal.terms.sections.toolsThirdParty.title"),
    ),
    t("legal.terms.sections.toolsThirdParty.tools"),
    t("legal.terms.sections.toolsThirdParty.thirdParty"),
  );

  blocks.push(
    heading("disclaimer", t("legal.terms.sections.disclaimer.title")),
    t("legal.terms.sections.disclaimer.asIs"),
    t("legal.terms.sections.disclaimer.liability"),
  );

  const contactList = emailLinksList(contacts);
  blocks.push(
    heading(
      "updates-contact",
      t("legal.terms.sections.updatesContact.title"),
    ),
    t("legal.terms.sections.updatesContact.updates"),
    t("legal.terms.sections.updatesContact.contact"),
    ...(contactList ? [contactList] : []),
  );

  return blocks.join("\n\n");
}
