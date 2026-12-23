export function meetsAdminEmailRequirement(profile) {
  return Boolean(profile?.emailVerified || (profile?.isPrimaryOwner && profile.emailDeliveryMode === "none"));
}
