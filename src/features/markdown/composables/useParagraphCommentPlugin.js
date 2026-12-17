import { watch } from "vue";
import { useGlobalEventListener } from "@/core/composables/useGlobalEventListener";
import { useParagraphCommentsCache } from "./useParagraphCommentsCache";
import { useLocale } from "@/i18n";

export const useParagraphComments = ({ enabled, resolver } = {}) => {
  const { t: translate, locale } = useLocale();
  const MAX_TITLE_LENGTH = 36;
  const { getCount, setCount } = useParagraphCommentsCache();

  const normalizeParagraphText = (value = "") => {
    return String(value)
      .replace(/ /g, " ")
      .replace(/[↩︎️]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  };

  const escapeHtml = (value = "") =>
    String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");

  const removeIgnoredTitleNodes = (root) => {
    root
      .querySelectorAll(
        [
          ".comment-trigger",
          ".paragraph-comment-count",
          ".footnote-ref",
          ".footnote-backref",
          ".comments-info",
          "[data-paragraph-comment-meta]",
          "[data-footnote-ref]",
          "[data-footnote-backref]",
          "[role='doc-noteref']",
          "[role='doc-backlink']",
          "[id^='fnref']",
          "a[href^='#fn']",
          "a[href^='#fnref']",
          "a.header-anchor",
        ].join(","),
      )
      .forEach((element) => element.remove());
  };

  const removeLiteralFootnoteMarkers = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node = walker.nextNode();

    while (node) {
      textNodes.push(node);
      node = walker.nextNode();
    }

    textNodes.forEach((textNode) => {
      textNode.textContent = textNode.textContent.replace(
        /\[\^[^\]\r\n]+\]/g,
        "",
      );
    });
  };

  const truncateTitleContent = (root) => {
    const fullText = normalizeParagraphText(root.textContent || "");
    if (fullText.length <= MAX_TITLE_LENGTH) return;

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    let node = walker.nextNode();
    let remaining = MAX_TITLE_LENGTH;
    let ellipsisAdded = false;

    while (node) {
      textNodes.push(node);
      node = walker.nextNode();
    }

    textNodes.forEach((textNode) => {
      if (remaining <= 0) {
        textNode.textContent = "";
        return;
      }

      const characters = Array.from(textNode.textContent || "");
      if (characters.length <= remaining) {
        remaining -= characters.length;
        return;
      }

      textNode.textContent = `${characters.slice(0, remaining).join("")}...`;
      remaining = 0;
      ellipsisAdded = true;
    });

    if (!ellipsisAdded && textNodes.length) {
      textNodes.at(-1).textContent += "...";
    }
  };

  const getParagraphTitleHtml = (paragraphElement) => {
    if (!paragraphElement) return escapeHtml(translate("reader.paragraphComments.current"));

    if (paragraphElement.dataset.readerFullParagraphText) {
      const paragraphText = normalizeParagraphText(
        paragraphElement.dataset.readerFullParagraphText,
      ).replace(/\[\^[^\]\r\n]+\]/g, "");
      const truncatedText =
        paragraphText.length > MAX_TITLE_LENGTH
          ? `${paragraphText.slice(0, MAX_TITLE_LENGTH)}...`
          : paragraphText;
      return escapeHtml(truncatedText || translate("reader.paragraphComments.current"));
    }

    const clonedElement = paragraphElement.cloneNode(true);
    removeIgnoredTitleNodes(clonedElement);
    removeLiteralFootnoteMarkers(clonedElement);

    if (clonedElement.matches(".markdown-link-card")) {
      const cardTitle = clonedElement.querySelector("[data-card-motion='title']");
      if (cardTitle) {
        truncateTitleContent(cardTitle);
        const titleText = normalizeParagraphText(cardTitle.textContent) || translate("reader.paragraphComments.current");
        const cardLink = cardTitle.closest("a[href]");
        if (!cardLink) return escapeHtml(titleText);

        const titleLink = document.createElement("a");
        for (const attribute of ["href", "target", "rel"]) {
          const value = cardLink.getAttribute(attribute);
          if (value) titleLink.setAttribute(attribute, value);
        }
        titleLink.textContent = titleText;
        return titleLink.outerHTML;
      }
    }

    const isFigure = clonedElement.matches("figure.markdown-figure");
    if (isFigure) {
      clonedElement.removeAttribute("id");
      clonedElement.removeAttribute("data-reader-paragraph-id");
      clonedElement.removeAttribute("data-source-type");
    }

    const contentNode = clonedElement.querySelector(
      "[data-paragraph-comment-content]",
    );
    const titleContent = contentNode || clonedElement;
    truncateTitleContent(titleContent);

    if (isFigure) return clonedElement.outerHTML;

    return normalizeParagraphText(titleContent.textContent || "")
      ? titleContent.innerHTML
      : escapeHtml(translate("reader.paragraphComments.current"));
  };

  const findParagraphElement = (paragraphId) => {
    const commentableNodes = document.querySelectorAll(
      "[data-reader-paragraph-id]",
    );
    return (
      Array.from(commentableNodes).find(
        (node) => node.dataset.readerParagraphId === paragraphId,
      ) || document.getElementById(paragraphId)
    );
  };

  const getCommentCountLabel = (count) => (count > 99 ? "99+" : `${count}`);

  const createCommentTrigger = (paragraphId, sourceType, count) => {
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "comment-trigger";
    trigger.dataset.paragraphId = paragraphId;
    trigger.dataset.sourceType = sourceType;
    trigger.setAttribute("aria-label", translate("reader.paragraphComments.open"));

    const indicator = document.createElement("span");
    indicator.className = "paragraph-comment-count";
    indicator.dataset.paragraphId = paragraphId;
    indicator.dataset.sourceType = sourceType;
    indicator.setAttribute("aria-label", translate("reader.paragraphComments.count"));
    indicator.textContent = getCommentCountLabel(count);

    trigger.append(indicator);
    return trigger;
  };

  const getOwnedCommentTriggers = (commentable) =>
    Array.from(commentable.querySelectorAll("button.comment-trigger")).filter(
      (trigger) =>
        trigger.closest("[data-reader-paragraph-id]") === commentable,
    );

  const COMMENTABLE_SELECTOR =
    "[data-reader-paragraph-id]:not([data-reader-comment-scope='chapter'])";

  const ensureCommentTriggerPosition = (commentable, trigger) => {
    if (!commentable.matches("li")) {
      const anchor = commentable.querySelector(":scope > a.header-anchor");
      if (anchor) {
        if (trigger.parentNode !== commentable || trigger.nextSibling !== anchor) {
          commentable.insertBefore(trigger, anchor);
        }
        return;
      }
      if (trigger.parentNode !== commentable || commentable.lastChild !== trigger) {
        commentable.append(trigger);
      }
      return;
    }

    const paragraph = commentable.querySelector(":scope > p");
    if (paragraph) {
      if (trigger.parentNode !== paragraph || paragraph.lastChild !== trigger) {
        paragraph.append(trigger);
      }
      return;
    }

    const nestedList = Array.from(commentable.children).find((child) =>
      child.matches("ul, ol"),
    );
    if (nestedList) {
      if (trigger.parentNode !== commentable || trigger.nextSibling !== nestedList) {
        commentable.insertBefore(trigger, nestedList);
      }
      return;
    }
    if (trigger.parentNode !== commentable || commentable.lastChild !== trigger) {
      commentable.append(trigger);
    }
  };

  const isNonFinalFootnoteSplit = (node) => {
    const splitToken = node.dataset.mobileFootnoteSplit;
    if (!splitToken) return false;
    const next = node.nextElementSibling;
    return Boolean(
      next?.classList.contains("mobile-footnote-continuation") &&
        next.dataset.mobileFootnoteSplit === splitToken,
    );
  };

  const syncCommentTriggerOnNode = (node, paragraphId, sourceType, count) => {
    const triggers = getOwnedCommentTriggers(node);

    if (count <= 0 || isNonFinalFootnoteSplit(node)) {
      triggers.forEach((trigger) => trigger.remove());
      return;
    }

    const [primaryTrigger, ...duplicateTriggers] = triggers;
    duplicateTriggers.forEach((trigger) => trigger.remove());

    if (!primaryTrigger) {
      ensureCommentTriggerPosition(
        node,
        createCommentTrigger(paragraphId, sourceType, count),
      );
      return;
    }

    const indicator = primaryTrigger.querySelector(".paragraph-comment-count");
    if (indicator) indicator.textContent = getCommentCountLabel(count);
    ensureCommentTriggerPosition(node, primaryTrigger);
  };

  const updateCountIndicators = (paragraphId, sourceType, count) => {
    document.querySelectorAll(COMMENTABLE_SELECTOR).forEach((node) => {
      if (
        node.dataset.readerParagraphId !== paragraphId ||
        (node.dataset.sourceType || "article") !== sourceType
      ) {
        return;
      }
      syncCommentTriggerOnNode(node, paragraphId, sourceType, count);
    });
  };

  const syncCommentTriggers = (root) => {
    if (!root) return;
    root.querySelectorAll(COMMENTABLE_SELECTOR).forEach((node) => {
      const paragraphId = node.dataset.readerParagraphId;
      if (!paragraphId) return;
      const sourceType = node.dataset.sourceType || "article";
      syncCommentTriggerOnNode(
        node,
        paragraphId,
        sourceType,
        getCount(paragraphId, sourceType),
      );
    });
  };

  const openParagraphComment = (paragraphId, sourceType = "article") => {
    if (!paragraphId) {
      console.error("段落 ID 未找到");
      return;
    }

    const paragraphElement = findParagraphElement(paragraphId);
    const titleHtml = getParagraphTitleHtml(paragraphElement);
    const reader = paragraphElement?.closest(".markdown-reading");
    document.dispatchEvent(
      new CustomEvent("paragraph-comment-modal-open", {
        detail: {
          paragraphId,
          sourceType,
          titleHtml,
          lang: reader?.lang || locale.value,
          resolver,
        },
      }),
    );
  };

  const handleCommentClick = (e) => {
    const trigger = e.target.closest(
      "button.comment-trigger[data-paragraph-id]",
    );
    if (!trigger || trigger.closest("[data-reader-comment-scope='chapter']")) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    openParagraphComment(
      trigger.dataset.paragraphId,
      trigger.dataset.sourceType || "article",
    );
  };

  const handleCommentOpen = (event) => {
    openParagraphComment(
      event.detail?.paragraphId,
      event.detail?.sourceType || "article",
    );
  };

  const handleParagraphMetadata = (event) => {
    const paragraphId = event?.detail?.paragraphId;
    const sourceType = event?.detail?.sourceType || "article";
    const count = Number(event?.detail?.totalCommentCount ?? 0);

    if (!paragraphId || !Number.isFinite(count)) {
      return;
    }

    setCount(paragraphId, count, sourceType);
    updateCountIndicators(paragraphId, sourceType, count);
  };

  const listeners = [
    useGlobalEventListener("click", handleCommentClick, true),
    useGlobalEventListener("paragraph-comment-metadata", handleParagraphMetadata),
    useGlobalEventListener("paragraph-comment-open", handleCommentOpen),
  ];

  const paragraphPlugin = (uuid, sourceType = "article") => {
    return (md) => {
      if (!md.renderer.rules) {
        md.renderer.rules = {};
      }

      const defaultParagraphOpen =
        md.renderer.rules.paragraph_open ||
        function (tokens, idx, options, env, self) {
          return self.renderToken(tokens, idx, options);
        };

      const defaultListItemOpen =
        md.renderer.rules.list_item_open ||
        function (tokens, idx, options, env, self) {
          return self.renderToken(tokens, idx, options);
        };

      const defaultListItemClose =
        md.renderer.rules.list_item_close ||
        function (tokens, idx, options, env, self) {
          return self.renderToken(tokens, idx, options);
        };

      const defaultHeadingOpen =
        md.renderer.rules.heading_open ||
        function (tokens, idx, options, env, self) {
          return self.renderToken(tokens, idx, options);
        };

      const getParagraphState = (env) => {
        if (!env.__paragraphComments) {
          env.__paragraphComments = {
            counter: 1,
            listItemDepth: 0,
          };
        }

        return env.__paragraphComments;
      };

      const assignCommentableAttributes = (
        token,
        paragraphId,
        { preserveId = false } = {},
      ) => {
        if (!preserveId) token.attrSet("id", paragraphId);
        token.attrSet("data-reader-paragraph-id", paragraphId);
        token.attrSet("data-source-type", sourceType);
        token.meta = {
          ...(token.meta || {}),
          paragraphId,
        };
      };

      md.renderer.rules.paragraph_open = function (
        tokens,
        idx,
        options,
        env,
        self,
      ) {
        if (tokens[idx].meta?.figureContinuation) {
          return defaultParagraphOpen(tokens, idx, options, env, self);
        }
        const state = getParagraphState(env);

        if (state.listItemDepth > 0) {
          return defaultParagraphOpen(tokens, idx, options, env, self);
        }

        const paragraphId = `${uuid}-${state.counter}`;

        state.counter += 1;
        assignCommentableAttributes(tokens[idx], paragraphId);

        return defaultParagraphOpen(tokens, idx, options, env, self);
      };

      md.renderer.rules.list_item_open = function (
        tokens,
        idx,
        options,
        env,
        self,
      ) {
        const state = getParagraphState(env);
        const paragraphId = `${uuid}-${state.counter}`;

        state.counter += 1;
        state.listItemDepth += 1;
        assignCommentableAttributes(tokens[idx], paragraphId);

        return defaultListItemOpen(tokens, idx, options, env, self);
      };

      md.renderer.rules.list_item_close = function (
        tokens,
        idx,
        options,
        env,
        self,
      ) {
        const state = getParagraphState(env);
        state.listItemDepth = Math.max(0, state.listItemDepth - 1);
        return defaultListItemClose(tokens, idx, options, env, self);
      };

      md.renderer.rules.heading_open = function (
        tokens,
        idx,
        options,
        env,
        self,
      ) {
        const state = getParagraphState(env);
        const paragraphId = `${uuid}-${state.counter}`;

        state.counter += 1;
        assignCommentableAttributes(tokens[idx], paragraphId, {
          preserveId: true,
        });

        return defaultHeadingOpen(tokens, idx, options, env, self);
      };
    };
  };

  watch(
    enabled,
    (active) => {
      for (const listener of listeners) {
        if (active) listener.addEventListener();
        else listener.removeEventListener();
      }
    },
    { immediate: true },
  );

  return { paragraphPlugin, syncCommentTriggers };
};
