export { PROFILE_SOURCE_STORAGE_KEY } from "@/core/constants/storage-keys";

const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;

export function isValidRoomCode(value) {
  return ROOM_CODE_PATTERN.test(value);
}
