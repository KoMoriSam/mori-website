import { adminRequest } from "@/core/api/admin";
import { sameAnnouncementRecord } from "./draft";

const RESOURCE = "announcements";

/**
 * 提交公告新建/修改并在无关公告变动导致冲突时自动更新版本重试一次。
 * 若同一条公告已变化或已被删除，返回 conflict 结果交由界面比对处理。
 */
export async function saveAnnouncementWithRetry({
  original,
  item,
  bumpRevision = false,
  expectedUpdatedAt,
  signal,
}) {
  const path = original
    ? `${RESOURCE}/${encodeURIComponent(original.id)}`
    : RESOURCE;
  const method = original ? "PUT" : "POST";

  const send = (version) =>
    adminRequest(path, {
      method,
      signal,
      data: {
        item,
        expectedUpdatedAt: version,
        ...(original && { bumpRevision }),
      },
    });

  try {
    const data = await send(expectedUpdatedAt);
    return { status: "saved", data };
  } catch (failure) {
    if (failure?.payload?.error !== "CONFLICT") throw failure;

    const latest = await adminRequest(RESOURCE, { signal });
    if (signal?.aborted) return { status: "aborted" };

    const latestItem = original
      ? (latest.items.find((entry) => entry.id === original.id) ?? null)
      : null;

    if (original && !sameAnnouncementRecord(original, latestItem)) {
      return { status: "conflict", latest: latestItem, data: latest };
    }

    const data = await send(latest.updatedAt);
    return { status: "saved", data };
  }
}
