<script>
import "@/features/markdown/styles/markdown.css";
import { computed, Fragment, h, inject, onMounted, provide, useId, watch } from "vue";
import { routerKey } from "vue-router";
import { MARKDOWN_RESOURCE_OVERRIDES } from "@/features/markdown/constants";
import { ensureMarkdownStyles } from "@/features/markdown/utils/load-markdown-styles";
import { ensureRemixIcons } from "@/core/utils/dom/remixicon-loader";
import Tooltip from "@/ui/display/Tooltip.vue";
import ContentImage from "@/ui/display/ContentImage.vue";

import {
  MARKDOWN_COMPONENT_RESOLVER,
  parseHtmlFragment,
  renderHtmlFragment,
} from "@/features/markdown/utils/render-html-vnodes";

const SCOPED_MARKDOWN_ANCHORS = Symbol("scoped-markdown-anchors");

export default {
  name: "RenderedContent",
  inheritAttrs: false,
  props: {
    html: {
      type: String,
      default: "",
    },
    resolver: {
      type: Function,
      default: null,
    },
    scopeAnchors: Boolean,
  },
  setup(props) {
    const router = inject(routerKey, null);
    const inheritedResolver = inject(MARKDOWN_COMPONENT_RESOLVER, null);
    const resourceOverrides = inject(MARKDOWN_RESOURCE_OVERRIDES, null);
    const activeResolver = computed(
      () => props.resolver || inheritedResolver || null,
    );
    const resolveComponent = (context) => activeResolver.value?.(context);
    const inheritedScope = inject(SCOPED_MARKDOWN_ANCHORS, null);
    const scopeAnchors = computed(() => props.scopeAnchors || inheritedScope?.value);
    const anchorPrefix = `markdown-${useId()}-`;
    provide(SCOPED_MARKDOWN_ANCHORS, scopeAnchors);
    const fragment = computed(() =>
      parseHtmlFragment(props.html, scopeAnchors.value ? anchorPrefix : ""),
    );
    const loadStyles = () => {
      void ensureMarkdownStyles(fragment.value);
      if (props.html?.includes("ri-")) {
        const matches = props.html.match(/\bri-[a-z0-9-]+\b/g);
        if (matches?.length) ensureRemixIcons(matches);
      }
    };

    onMounted(loadStyles);
    watch(fragment, loadStyles, { flush: "post" });

    provide(MARKDOWN_COMPONENT_RESOLVER, resolveComponent);

    return () =>
      h(
        Fragment,
        null,
        renderHtmlFragment(
          fragment.value,
          activeResolver.value,
          router,
          resourceOverrides,
          Tooltip,
          ContentImage,
        ),
      );
  },
};
</script>
