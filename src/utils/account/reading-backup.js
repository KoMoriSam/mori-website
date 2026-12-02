export const READING_BACKUP_VERSION = 1;
export const READING_BACKUP_MAX_BYTES = 256 * 1024;

const isPlainObject = (value) =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

export function createReadingBackupPayload(readingState, readerSettings) {
  return {
    version: READING_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    readingState: isPlainObject(readingState) ? readingState : {},
    readerSettings: isPlainObject(readerSettings) ? readerSettings : {},
  };
}

export function parseReadingBackupPayload(text) {
  if (typeof text !== "string" || text.length > READING_BACKUP_MAX_BYTES) {
    return { ok: false };
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  if (!isPlainObject(parsed) || parsed.version !== READING_BACKUP_VERSION) {
    return { ok: false };
  }
  if (!isPlainObject(parsed.readingState) || !isPlainObject(parsed.readerSettings)) {
    return { ok: false };
  }
  return {
    ok: true,
    readingState: parsed.readingState,
    readerSettings: parsed.readerSettings,
  };
}
