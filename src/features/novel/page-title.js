import { ref } from "vue";
import { defineStore } from "pinia";

const DEFAULT_NOVEL_TITLE = "《向远方》 | 远方之森";

export const useNovelPageTitleStore = defineStore("novel-page-title", () => {
  const title = ref(DEFAULT_NOVEL_TITLE);
  return { title };
});
