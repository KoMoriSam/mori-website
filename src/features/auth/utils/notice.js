const failureMessages = {
  start: "oauth-start",
  denied: "oauth-denied",
  state: "oauth-state",
  exchange: "oauth-exchange",
  profile: "oauth-profile",
  database: "oauth-database",
  session: "oauth-session",
  grant: "oauth-grant",
  unavailable: "oauth-unavailable",
  provider_taken: "provider-taken",
  email_exists: "email-exists",
  link_session: "link-session",
  link_unavailable: "link-unavailable",
  link_rate_limited: "link-rate-limited",
  disabled: "account-disabled",
};

export function authFailureMessage(failure) {
  return Object.hasOwn(failureMessages, failure) ? failureMessages[failure] : "session-invalid";
}
