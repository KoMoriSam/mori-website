import { h } from "vue";
import { useGlobalEventListener } from "@/core/composables/useGlobalEventListener";
import { useModal } from "@/core/composables/useModal";
import { useLocale } from "@/i18n";
import ParagraphComments from "../components/ParagraphComments.vue";
import ParagraphQuote from "../components/ParagraphQuote.vue";
import { RESPONSIVE_COMMENT_DIALOG_SIZE_CLASS } from "../layout";

export function useParagraphCommentModal() {
  const modal = useModal();
  const { t: translate, locale } = useLocale();

  const { addEventListener } = useGlobalEventListener(
    "paragraph-comment-modal-open",
    (event) => {
      const {
        paragraphId,
        sourceType = "article",
        titleHtml = "",
        lang,
        resolver,
      } = event.detail || {};
      if (!paragraphId) return;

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
        panelClass: RESPONSIVE_COMMENT_DIALOG_SIZE_CLASS,
      });
    },
  );
  addEventListener();
}
