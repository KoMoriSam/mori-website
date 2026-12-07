export const LEGACY_NICKNAME_STORAGE_KEY = "mori:games:nickname";
export const PROFILE_SOURCE_STORAGE_KEY = "mori:games:profile-source";

const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;

export function isValidRoomCode(value) {
  return ROOM_CODE_PATTERN.test(value);
}
