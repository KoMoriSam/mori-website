function cleanString(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function buildMailtoHref(recipient, { subject = "", body = "" } = {}) {
  const address = cleanString(recipient);
  if (!address) return "";
  const query = [];
  const cleanSubject = cleanString(subject);
  if (cleanSubject) {
    query.push(`subject=${encodeURIComponent(cleanSubject)}`);
  }
  const normalizedBody =
    typeof body === "string" ? body.replace(/\r?\n/g, "\r\n") : "";
  if (normalizedBody.trim()) {
    query.push(`body=${encodeURIComponent(normalizedBody)}`);
  }
  return query.length
    ? `mailto:${address}?${query.join("&")}`
    : `mailto:${address}`;
}

function formatAccountIdentity(account) {
  const displayName =
    cleanString(account?.displayName) ||
    cleanString(account?.nickname) ||
    cleanString(account?.name);
  const uidLabel = account?.uid != null ? account.uid : "";
  const rawHandle =
    cleanString(account?.username) || cleanString(account?.login);
  const handle = rawHandle ? `@${rawHandle}` : "";
  const email = cleanString(account?.email);
  const subjectTag = [uidLabel, handle || email || displayName]
    .filter(Boolean)
    .join(" · ");
  return { displayName, uidLabel, handle, email, subjectTag };
}

function formatAccountLines(account, t) {
  const { displayName, uidLabel, handle, email } =
    formatAccountIdentity(account);
  const lines = [];
  if (displayName) {
    lines.push(
      t("common.contactMail.fields.displayName", { value: displayName }),
    );
  }
  if (uidLabel) {
    lines.push(t("common.contactMail.fields.uid", { value: uidLabel }));
  }
  if (handle) {
    lines.push(t("common.contactMail.fields.handle", { value: handle }));
  }
  if (email) {
    lines.push(t("common.contactMail.fields.email", { value: email }));
  }
  return lines;
}

function composeMailBody(intro, detailLines, detailsPrompt) {
  const sections = [intro];
  if (detailLines.length) sections.push(detailLines.join("\r\n"));
  if (detailsPrompt) sections.push(`${detailsPrompt}\r\n`);
  return sections.join("\r\n\r\n");
}

export function buildAccountDisabledMailHref({
  recipient,
  account = null,
  disabledAt = null,
  disabledUntil = null,
  reason = "",
  t,
  date,
}) {
  if (!cleanString(recipient)) return "";
  const { subjectTag } = formatAccountIdentity(account);
  const subject = subjectTag
    ? t("common.contactMail.accountDisabled.subjectWithAccount", {
        account: subjectTag,
      })
    : t("common.contactMail.accountDisabled.subject");

  const lines = formatAccountLines(account, t);
  const hasAt =
    typeof disabledAt === "number" &&
    Number.isFinite(disabledAt) &&
    disabledAt > 0;
  const hasUntil =
    typeof disabledUntil === "number" &&
    Number.isFinite(disabledUntil) &&
    disabledUntil > 0;
  if (hasAt || hasUntil) {
    lines.push(
      t("common.contactMail.fields.disabledType", {
        value: t(
          hasUntil
            ? "common.contactMail.disabledTypes.temporary"
            : "common.contactMail.disabledTypes.permanent",
        ),
      }),
    );
  }
  if (hasAt) {
    lines.push(
      t("common.contactMail.fields.disabledAt", {
        value: date(disabledAt, { dateStyle: "medium", timeStyle: "short" }),
      }),
    );
  }
  if (hasUntil) {
    lines.push(
      t("common.contactMail.fields.disabledUntil", {
        value: date(disabledUntil, { dateStyle: "medium", timeStyle: "short" }),
      }),
    );
  }
  const cleanReason = cleanString(reason);
  if (cleanReason) {
    lines.push(
      t("common.contactMail.fields.disabledReason", { value: cleanReason }),
    );
  }

  return buildMailtoHref(recipient, {
    subject,
    body: composeMailBody(
      t("common.contactMail.accountDisabled.intro"),
      lines,
      t("common.contactMail.accountDisabled.details"),
    ),
  });
}

export function buildNovelAccessMailHref({ recipient, account = null, t }) {
  if (!cleanString(recipient)) return "";
  const { subjectTag } = formatAccountIdentity(account);
  const subject = subjectTag
    ? t("common.contactMail.novelAccess.subjectWithAccount", {
        account: subjectTag,
      })
    : t("common.contactMail.novelAccess.subject");

  return buildMailtoHref(recipient, {
    subject,
    body: composeMailBody(
      t("common.contactMail.novelAccess.intro"),
      formatAccountLines(account, t),
      t("common.contactMail.novelAccess.details"),
    ),
  });
}

export function buildModuleMaintenanceMailHref({
  recipient,
  moduleName = "",
  targetPath = "",
  account = null,
  t,
}) {
  if (!cleanString(recipient)) return "";
  const cleanModule = cleanString(moduleName);
  const cleanPath = cleanString(targetPath);
  const lines = [];
  if (cleanModule) {
    lines.push(t("common.contactMail.fields.module", { value: cleanModule }));
  }
  if (cleanPath) {
    lines.push(t("common.contactMail.fields.pageUrl", { value: cleanPath }));
  }
  lines.push(...formatAccountLines(account, t));

  return buildMailtoHref(recipient, {
    subject: t("common.contactMail.moduleMaintenance.subject", {
      module: cleanModule,
    }),
    body: composeMailBody(
      t("common.contactMail.moduleMaintenance.intro"),
      lines,
      t("common.contactMail.moduleMaintenance.details"),
    ),
  });
}

export function buildSiteContactMailHref({
  recipient,
  pageUrl = "",
  account = null,
  t,
}) {
  if (!cleanString(recipient)) return "";
  const lines = [];
  const cleanUrl = cleanString(pageUrl);
  if (cleanUrl) {
    lines.push(t("common.contactMail.fields.pageUrl", { value: cleanUrl }));
  }
  lines.push(...formatAccountLines(account, t));

  return buildMailtoHref(recipient, {
    subject: t("common.contactMail.contact.subject"),
    body: composeMailBody(
      t("common.contactMail.contact.intro"),
      lines,
      t("common.contactMail.contact.details"),
    ),
  });
}

export function buildSiteFeedbackMailHref({
  recipient,
  pageUrl = "",
  locale = "",
  account = null,
  t,
}) {
  if (!cleanString(recipient)) return "";
  const lines = [];
  const cleanUrl = cleanString(pageUrl);
  const cleanLocale = cleanString(locale);
  if (cleanUrl) {
    lines.push(t("common.contactMail.fields.pageUrl", { value: cleanUrl }));
  }
  if (cleanLocale) {
    lines.push(t("common.contactMail.fields.locale", { value: cleanLocale }));
  }
  lines.push(...formatAccountLines(account, t));

  return buildMailtoHref(recipient, {
    subject: t("common.contactMail.feedback.subject"),
    body: composeMailBody(
      t("common.contactMail.feedback.intro"),
      lines,
      t("common.contactMail.feedback.details"),
    ),
  });
}

export function buildBugReportMailHref({
  recipient,
  pageUrl = "",
  locale = "",
  userAgent = "",
  account = null,
  t,
}) {
  if (!cleanString(recipient)) return "";
  const lines = [];
  const cleanUrl = cleanString(pageUrl);
  const cleanLocale = cleanString(locale);
  const cleanAgent = cleanString(userAgent);
  if (cleanUrl) {
    lines.push(t("common.contactMail.fields.pageUrl", { value: cleanUrl }));
  }
  if (cleanLocale) {
    lines.push(t("common.contactMail.fields.locale", { value: cleanLocale }));
  }
  if (cleanAgent) {
    lines.push(t("common.contactMail.fields.userAgent", { value: cleanAgent }));
  }
  lines.push(...formatAccountLines(account, t));

  return buildMailtoHref(recipient, {
    subject: t("common.contactMail.issue.subject"),
    body: composeMailBody(
      t("common.contactMail.issue.intro"),
      lines,
      t("common.contactMail.issue.details"),
    ),
  });
}

export function buildSecurityPrivacyMailHref({
  recipient,
  pageUrl = "",
  account = null,
  scope = "security",
  t,
}) {
  if (!cleanString(recipient)) return "";
  const isPrivacy = scope === "privacy";
  const { subjectTag } = formatAccountIdentity(account);
  const subject = isPrivacy
    ? subjectTag
      ? t("common.contactMail.privacy.subjectWithAccount", {
          account: subjectTag,
        })
      : t("common.contactMail.privacy.subject")
    : t("common.contactMail.security.subject");

  const lines = [];
  const cleanUrl = cleanString(pageUrl);
  if (isPrivacy) {
    lines.push(...formatAccountLines(account, t));
    if (cleanUrl) {
      lines.push(t("common.contactMail.fields.pageUrl", { value: cleanUrl }));
    }
  } else {
    if (cleanUrl) {
      lines.push(t("common.contactMail.fields.pageUrl", { value: cleanUrl }));
    }
    lines.push(...formatAccountLines(account, t));
  }

  return buildMailtoHref(recipient, {
    subject,
    body: composeMailBody(
      t(
        isPrivacy
          ? "common.contactMail.privacy.intro"
          : "common.contactMail.security.intro",
      ),
      lines,
      t(
        isPrivacy
          ? "common.contactMail.privacy.details"
          : "common.contactMail.security.details",
      ),
    ),
  });
}

export function buildCopyrightMailHref({
  recipient,
  kind = "",
  title = "",
  url = "",
  licenseLabel = "",
  t,
}) {
  if (!cleanString(recipient)) return "";
  const cleanTitle = cleanString(title);
  const cleanUrl = cleanString(url);
  const cleanLicense = cleanString(licenseLabel);
  const subject = cleanTitle
    ? t("common.contactMail.copyright.subjectWithTitle", { title: cleanTitle })
    : t("common.contactMail.copyright.subject");

  const lines = [];
  if (kind === "blog" || kind === "novel") {
    lines.push(
      t("common.contactMail.fields.contentType", {
        value: t(`common.contactMail.contentTypes.${kind}`),
      }),
    );
  }
  if (cleanTitle) {
    lines.push(
      t("common.contactMail.fields.contentTitle", { value: cleanTitle }),
    );
  }
  if (cleanUrl) {
    lines.push(t("common.contactMail.fields.pageUrl", { value: cleanUrl }));
  }
  if (cleanLicense) {
    lines.push(t("common.contactMail.fields.license", { value: cleanLicense }));
  }

  return buildMailtoHref(recipient, {
    subject,
    body: composeMailBody(
      t("common.contactMail.copyright.intro"),
      lines,
      t("common.contactMail.copyright.details"),
    ),
  });
}
