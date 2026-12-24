import { ref, watch } from "vue";
import { useOptionalActivitySyncStore } from "@/features/account/activity-sync";
import {
  possibleMarks,
  validNotes,
  notesKey,
  readNotes,
  writeNotes,
} from "@/features/games/avalon/utils/notes";

export function useAvalonNotes(room) {
  const activitySync = useOptionalActivitySyncStore();
  const marks = ref({});
  const storage = () => {
    try {
      return typeof window === "undefined" ? null : window.localStorage;
    } catch {
      return null;
    }
  };
  let loadedContext = "";
  watch(
    [
      () => room.value.code,
      () => room.value.selfId,
      () => room.value.game,
      () => room.value.phase,
      () => room.value.self,
      () => room.value.publicRoles,
      () => room.value.questIndex,
      () => room.value.recruitedId,
      () => room.value.history,
    ],
    () => {
      const current = room.value;
      const context = `${notesKey(current)}:${current.game}`;
      if (current.phase === "finished") {
        const hadMarks = Object.keys(marks.value).length > 0;
        marks.value = {};
        writeNotes(storage(), current, {});
        if (hadMarks) {
          activitySync?.recordAvalonNotes(current.code, current.selfId, current.game, {});
        }
      } else if (loadedContext !== context)
        marks.value = readNotes(storage(), current);
      else {
        const next = validNotes(current, marks.value);
        if (Object.keys(next).length !== Object.keys(marks.value).length) {
          marks.value = next;
          writeNotes(storage(), current, next);
          activitySync?.recordAvalonNotes(current.code, current.selfId, current.game, next);
        }
      }
      loadedContext = context;
    },
    { immediate: true, flush: "sync" },
  );
  if (activitySync) {
    watch(
      () => activitySync.gamesRevision,
      () => {
        const current = room.value;
        if (!current?.code || current.phase === "finished") return;
        marks.value = readNotes(storage(), current);
      },
    );
  }
  function markPlayer(id, mark) {
    const current = room.value;
    if (
      current.phase === "finished" ||
      id === current.selfId ||
      !current.players.some((player) => player.id === id) ||
      (mark && !possibleMarks(current, id).includes(mark))
    )
      return;
    const next = { ...marks.value };
    if (mark) next[id] = mark;
    else delete next[id];
    marks.value = next;
    writeNotes(storage(), current, next);
    activitySync?.recordAvalonNotes(current.code, current.selfId, current.game, next);
  }
  return { marks, markPlayer };
}
