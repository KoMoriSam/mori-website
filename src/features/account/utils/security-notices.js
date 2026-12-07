export function accountSecurityNotices({ security, passkeys, identities, adminEmailRequired = false }) {
  const { email, emailVerifiedAt, pendingEmail, hasPassword, authMethodCount } = security;
  const emailVerified = Boolean(email && emailVerifiedAt);
  const hasPasskey = passkeys.length > 0;
  const groups = {
    error: { level: "error", messages: [], actions: new Set() },
    warning: { level: "warning", messages: [], actions: new Set() },
    info: { level: "info", messages: [], actions: new Set() },
  };

  function add(level, key, actions = [], params) {
    groups[level].messages.push({ key, params, actions });
    for (const action of actions) groups[level].actions.add(action);
  }

  if (adminEmailRequired) {
    add("error", "verifyEmailForAdmin", ["email"]);
  } else if (pendingEmail) {
    add(emailVerified ? "info" : "warning", "pendingEmailVerification", ["email"]);
  } else if (!emailVerified) {
    add("warning", email ? "unverifiedLoginEmail" : "missingLoginEmail", ["email"]);
  }
  if (!emailVerified && !pendingEmail && !security.emailDeliveryAvailable) {
    add(adminEmailRequired ? "error" : "warning", security.emailQuotaPaused ? "emailSendingPaused" : "emailSendingUnavailable");
  }

  if (authMethodCount === 0) {
    add("error", "noSignInMethods", ["password", "passkey"]);
  } else if (!hasPassword && !hasPasskey) {
    const onlyOne = authMethodCount === 1;
    add(onlyOne ? "warning" : "info", onlyOne ? "onlyThirdPartyMethod" : "missingPasswordAndPasskey", ["password", "passkey"]);
  } else if (!hasPassword) {
    add("info", "missingPassword", ["password"]);
  } else if (!hasPasskey) {
    add("info", "missingPasskey", ["passkey"]);
  }

  for (const identity of identities) {
    if (identity.linked && identity.refreshExpires && !identity.authorized) {
      add("warning", "expiredProviderAuthorization", ["identities"], { provider: identity.provider });
    }
  }

  return Object.values(groups)
    .filter(({ messages }) => messages.length)
    .map(({ level, messages, actions }) => ({ level, messages, actions: [...actions] }));
}
