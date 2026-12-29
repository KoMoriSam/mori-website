import { h } from "vue";
import { useGlobalEventListener } from "@/core/composables/useGlobalEventListener";
import { useModal } from "@/core/composables/useModal";
import { useToast } from "@/core/composables/useToast";
import { useLocale } from "@/i18n";
import { RESPONSIVE_COMMENT_DIALOG_SIZE_CLASS } from "../layout";

let paragraphModalComponents = null;
let paragraphModalPromise = null;

function loadParagraphCommentComponents() {
  if (paragraphModalComponents) return Promise.resolve(paragraphModalComponents);
  if (!paragraphModalPromise) {
    paragraphModalPromise = Promise.all([
      import("../components/ParagraphComments.vue"),
      import("../components/ParagraphQuote.vue"),
    ])
      .then(([commentsMod, quoteMod]) => {
        paragraphModalComponents = {
          ParagraphComments: commentsMod.default,
          ParagraphQuote: quoteMod.default,
        };
        return paragraphModalComponents;
      })
      .catch((error) => {
        paragraphModalPromise = null;
        throw error;
      });
  }
  return paragraphModalPromise;
}

export function prefetchParagraphCommentModal() {
  if (import.meta.env.SSR || paragraphModalComponents) return;
  void loadParagraphCommentComponents().catch((error) => {
    console.warn("段落评论弹窗预加载失败", error);
  });
}

export function useParagraphCommentModal() {
  const modal = useModal();
  const toast = useToast();
  const { t: translate, locale } = useLocale();
  let openRequestId = 0;

  const { addEventListener } = useGlobalEventListener(
    "paragraph-comment-modal-open",
    async (event) => {
      const {
        paragraphId,
        sourceType = "article",
        titleHtml = "",
        lang,
        resolver,
      } = event.detail || {};
      if (!paragraphId) return;

      const requestId = ++openRequestId;
      let components;
      try {
        components = await loadParagraphCommentComponents();
      } catch (error) {
        console.error("段落评论弹窗加载失败", error);
        if (requestId === openRequestId) {
          toast.error(translate("markdown.content.loadFailed"));
        }
        return;
      }
      if (requestId !== openRequestId) return;

      const { ParagraphComments, ParagraphQuote } = components;
      const titleNode = h("hgroup", { class: "space-y-1" }, [
        h("h3", { class: "text-base" }, translate("reader.paragraphComments.current")),
        h(ParagraphQuote, {
          html: titleHtml,
          lang: lang || locale.value,
          resolver,
        }),
      ]);

      modal.info(titleNode, h(ParagraphComments, { paragraphId, sourceType }), {
        buttonMode: "close",
        scrollContent: "nested",
        panelClass: [
          "lg:h-[min(82dvh,46rem)]",
          RESPONSIVE_COMMENT_DIALOG_SIZE_CLASS,
        ],
      });
    },
  );
  addEventListener();
}
