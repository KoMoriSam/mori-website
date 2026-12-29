<template>
  <ActionMenu
    ref="menu"
    :label="t('markdown.editor.contextMenu.label')"
    :groups="groups"
    placement="side"
    align="start"
    :gap="4"
    preserve-selection
    panel-class="min-w-48 max-w-64"
    @select="handleSelect"
    @close="emit('close')"
  >
    <template v-if="quickBar.length" #before>
      <div
        class="flex flex-wrap items-center gap-0.5"
        role="toolbar"
        :aria-label="quickBarLabel"
      >
        <Tooltip
          v-for="btn in quickBar"
          :key="btn.id"
          :text="btn.label"
        >
          <button
            type="button"
            class="btn btn-ghost btn-xs btn-square"
            :class="{ 'btn-active': btn.active }"
            :aria-label="btn.label"
            :aria-pressed="btn.active || undefined"
            @mousedown.prevent
            @click="triggerQuick(btn.id)"
          >
            <i :class="btn.icon" aria-hidden="true"></i>
          </button>
        </Tooltip>
      </div>
    </template>

    <template #item-trailing="{ item }">
      <span
        v-if="item.shortcut"
        class="font-mono text-xs text-base-content/45"
      >
        {{ item.shortcut }}
      </span>
    </template>
  </ActionMenu>
</template>

<script setup>
import { computed, nextTick, ref, shallowRef } from "vue";
import { useLocale } from "@/i18n";
import ActionMenu from "@/ui/display/ActionMenu.vue";
import Tooltip from "@/ui/display/Tooltip.vue";

const props = defineProps({
  exclude: { type: Array, default: () => [] },
});
const emit = defineEmits(["action", "close"]);
const { t } = useLocale();
const menu = ref(null);
const context = shallowRef(null);

const excluded = computed(() => new Set(props.exclude));
const allowed = (key) => !excluded.value.has(key);

const quickBarLabel = computed(() => {
  const ctx = context.value;
  if (!ctx) return "";
  if (ctx.hasSelection) return t("markdown.editor.toolbar.label");
  if (ctx.table) return t("markdown.editor.table.align");
  if (ctx.callout && !ctx.callout.isSocial) {
    return t("markdown.editor.contextMenu.calloutFold");
  }
  if (ctx.image?.isWiki) return t("markdown.editor.contextMenu.imageAlign");
  if (ctx.heading) return t("markdown.editor.toolbar.heading");
  return "";
});

const quickBar = computed(() => {
  const ctx = context.value;
  if (!ctx) return [];

  if (ctx.hasSelection) {
    const items = [];
    if (allowed("bold")) {
      items.push({ id: "format:bold", icon: "ri-bold", label: t("markdown.editor.toolbar.bold") });
    }
    if (allowed("italic")) {
      items.push({ id: "format:italic", icon: "ri-italic", label: t("markdown.editor.toolbar.italic") });
    }
    if (allowed("strike")) {
      items.push({ id: "format:strike", icon: "ri-strikethrough", label: t("markdown.editor.toolbar.strike") });
    }
    items.push({ id: "format:highlight", icon: "ri-mark-pen-line", label: t("markdown.editor.contextMenu.highlight") });
    if (allowed("code")) {
      items.push({ id: "format:code", icon: "ri-code-line", label: t("markdown.editor.toolbar.code") });
    }
    if (allowed("link")) {
      items.push({ id: "format:link", icon: "ri-link", label: t("markdown.editor.toolbar.link") });
    }
    if (allowed("math")) {
      items.push({ id: "format:math", icon: "ri-functions", label: t("markdown.editor.toolbar.math") });
    }
    items.push({ id: "format:clearFormat", icon: "ri-format-clear", label: t("markdown.editor.contextMenu.clearFormat") });
    return items;
  }

  if (ctx.table && ctx.table.scope !== "row") {
    return [
      {
        id: "table:alignLeft",
        icon: "ri-align-left",
        label: t("markdown.editor.table.alignLeft"),
        active: ctx.table.align === "left",
      },
      {
        id: "table:alignCenter",
        icon: "ri-align-center",
        label: t("markdown.editor.table.alignCenter"),
        active: ctx.table.align === "center",
      },
      {
        id: "table:alignRight",
        icon: "ri-align-right",
        label: t("markdown.editor.table.alignRight"),
        active: ctx.table.align === "right",
      },
    ];
  }

  if (ctx.callout && !ctx.callout.isSocial) {
    return [
      {
        id: "callout:fold:none",
        icon: "ri-subtract-line",
        label: t("markdown.editor.contextMenu.foldNone"),
        active: ctx.callout.foldState === "none",
      },
      {
        id: "callout:fold:open",
        icon: "ri-arrow-down-s-line",
        label: t("markdown.editor.contextMenu.foldOpen"),
        active: ctx.callout.foldState === "open",
      },
      {
        id: "callout:fold:collapsed",
        icon: "ri-arrow-right-s-line",
        label: t("markdown.editor.contextMenu.foldCollapsed"),
        active: ctx.callout.foldState === "collapsed",
      },
    ];
  }

  if (ctx.image?.isWiki) {
    return [
      {
        id: "image:align:none",
        icon: "ri-layout-line",
        label: t("markdown.editor.contextMenu.alignDefault"),
        active: !ctx.image.align,
      },
      {
        id: "image:align:left",
        icon: "ri-align-left",
        label: t("markdown.editor.table.alignLeft"),
        active: ctx.image.align === "left",
      },
      {
        id: "image:align:center",
        icon: "ri-align-center",
        label: t("markdown.editor.table.alignCenter"),
        active: ctx.image.align === "center",
      },
      {
        id: "image:align:right",
        icon: "ri-align-right",
        label: t("markdown.editor.table.alignRight"),
        active: ctx.image.align === "right",
      },
    ];
  }

  if (ctx.heading && allowed("heading")) {
    return [
      { id: "format:heading1", icon: "ri-h-1", label: "H1", active: ctx.heading.level === 1 },
      { id: "format:heading2", icon: "ri-h-2", label: "H2", active: ctx.heading.level === 2 },
      { id: "format:heading3", icon: "ri-h-3", label: "H3", active: ctx.heading.level === 3 },
      {
        id: "format:paragraph",
        icon: "ri-paragraph",
        label: t("markdown.editor.contextMenu.toParagraph"),
      },
    ];
  }

  return [];
});

const groups = computed(() => {
  const ctx = context.value;
  if (!ctx) return [];
  const result = [];

  if (ctx.table) {
    const tbl = ctx.table;
    const scope = tbl.scope;
    const showRow = !scope || scope === "row";
    const showCol = !scope || scope === "column";

    if (showRow) {
      result.push({
        items: [
          {
            id: "table:insertRowAbove",
            icon: "ri-insert-row-top",
            label: t("markdown.editor.table.insertRowAbove"),
            disabled: tbl.isHeader,
          },
          {
            id: "table:insertRowBelow",
            icon: "ri-insert-row-bottom",
            label: t("markdown.editor.table.insertRowBelow"),
          },
          {
            id: "table:moveRowUp",
            icon: "ri-arrow-up-line",
            label: t("markdown.editor.table.moveRowUp"),
            disabled: tbl.rowIdx <= 1,
          },
          {
            id: "table:moveRowDown",
            icon: "ri-arrow-down-line",
            label: t("markdown.editor.table.moveRowDown"),
            disabled: tbl.isHeader || tbl.rowIdx >= tbl.rowCount - 1,
          },
          {
            id: "table:duplicateRow",
            icon: "ri-file-copy-line",
            label: t("markdown.editor.table.duplicateRow"),
          },
          {
            id: "table:deleteRow",
            icon: "ri-delete-row",
            label: t("markdown.editor.table.deleteRow"),
            destructive: true,
            disabled: tbl.isHeader,
          },
        ],
      });
    }

    if (showCol) {
      result.push({
        items: [
          {
            id: "table:insertColLeft",
            icon: "ri-insert-column-left",
            label: t("markdown.editor.table.insertColLeft"),
          },
          {
            id: "table:insertColRight",
            icon: "ri-insert-column-right",
            label: t("markdown.editor.table.insertColRight"),
          },
          {
            id: "table:moveColLeft",
            icon: "ri-arrow-left-line",
            label: t("markdown.editor.table.moveColLeft"),
            disabled: tbl.colIdx <= 0,
          },
          {
            id: "table:moveColRight",
            icon: "ri-arrow-right-line",
            label: t("markdown.editor.table.moveColRight"),
            disabled: tbl.colIdx >= tbl.colCount - 1,
          },
          {
            id: "table:deleteCol",
            icon: "ri-delete-column",
            label: t("markdown.editor.table.deleteCol"),
            destructive: true,
            disabled: tbl.colCount <= 1,
          },
        ],
      });
    }

    if (!scope) {
      const tableMeta = [];
      if (ctx.mode === "live") {
        tableMeta.push({
          id: "table:toggleSource",
          icon: tbl.rawMode ? "ri-table-view" : "ri-code-s-slash-line",
          label: tbl.rawMode
            ? t("markdown.editor.table.visualMode")
            : t("markdown.editor.table.sourceMode"),
        });
      }
      tableMeta.push({
        id: "table:deleteTable",
        icon: "ri-delete-bin-line",
        label: t("markdown.editor.table.deleteTable"),
        destructive: true,
      });
      result.push({ items: tableMeta });
    }
  } else {
    const contextItems = [];
    if (ctx.link) {
      if (ctx.link.href) {
        contextItems.push({
          id: "link:open",
          icon: "ri-external-link-line",
          label: t("reader.contextMenu.open"),
          href: ctx.link.href,
        });
        contextItems.push({
          id: "link:copyHref",
          icon: "ri-links-line",
          label: t("markdown.editor.contextMenu.copyLink"),
        });
      }
      contextItems.push({
        id: "link:unlink",
        icon: "ri-link-unlink-m",
        label: t("markdown.editor.contextMenu.unlink"),
      });
    }

    if (ctx.image) {
      contextItems.push({
        id: "image:copySrc",
        icon: "ri-links-line",
        label: t("markdown.editor.contextMenu.copyImageUrl"),
      });
      if (ctx.mode === "live") {
        contextItems.push({
          id: "image:editSource",
          icon: "ri-edit-line",
          label: t("markdown.editor.contextMenu.editSource"),
        });
      }
      contextItems.push({
        id: "image:delete",
        icon: "ri-delete-bin-line",
        label: t("markdown.editor.contextMenu.deleteBlock"),
        destructive: true,
      });
    }

    if (ctx.codeBlock) {
      contextItems.push({
        id: "codeBlock:copy",
        icon: "ri-file-copy-line",
        label: t("markdown.editor.contextMenu.copyCode"),
      });
      if (ctx.mode === "live") {
        contextItems.push({
          id: "codeBlock:editHeader",
          icon: "ri-edit-line",
          label: t("markdown.editor.contextMenu.editCodeHeader"),
        });
      }
      contextItems.push({
        id: "codeBlock:delete",
        icon: "ri-delete-bin-line",
        label: t("markdown.editor.contextMenu.deleteBlock"),
        destructive: true,
      });
    }

    if (ctx.callout) {
      if (ctx.mode === "live") {
        contextItems.push({
          id: "callout:editHeader",
          icon: "ri-edit-line",
          label: t("markdown.editor.contextMenu.editTitle"),
        });
      }
      if (!ctx.callout.isSocial) {
        contextItems.push({
          id: "callout:toQuote",
          icon: "ri-double-quotes-l",
          label: t("markdown.editor.contextMenu.calloutToQuote"),
        });
      }
    }

    if (ctx.math) {
      contextItems.push({
        id: "math:copyLatex",
        icon: "ri-braces-line",
        label: t("reader.contextMenu.copyLatex"),
      });
      if (!ctx.math.isEnv) {
        contextItems.push({
          id: "math:toggleDisplay",
          icon: "ri-functions",
          label: ctx.math.display
            ? t("markdown.editor.contextMenu.mathToInline")
            : t("markdown.editor.contextMenu.mathToBlock"),
        });
      }
      if (ctx.mode === "live") {
        contextItems.push({
          id: "math:editSource",
          icon: "ri-edit-line",
          label: t("markdown.editor.contextMenu.editSource"),
        });
      }
    }

    if (ctx.task) {
      contextItems.push({
        id: "task:toggle",
        icon: ctx.task.checked ? "ri-checkbox-blank-line" : "ri-checkbox-line",
        label: ctx.task.checked
          ? t("markdown.editor.contextMenu.uncheckTask")
          : t("markdown.editor.contextMenu.checkTask"),
      });
    }

    if (contextItems.length) {
      result.push({ items: contextItems });
    }
  }

  if (!ctx.table?.scope) {
    const clipboardItems = [
      {
        id: "edit:cut",
        icon: "ri-scissors-line",
        label: t("markdown.editor.contextMenu.cut"),
        shortcut: "Ctrl+X",
        disabled: !ctx.hasSelection,
      },
      {
        id: "edit:copy",
        icon: "ri-file-copy-line",
        label: t("markdown.editor.contextMenu.copy"),
        shortcut: "Ctrl+C",
        disabled: !ctx.hasSelection,
      },
      {
        id: "edit:paste",
        icon: "ri-clipboard-line",
        label: t("markdown.editor.contextMenu.paste"),
        shortcut: "Ctrl+V",
      },
    ];
    if (!ctx.table) {
      clipboardItems.push({
        id: "edit:selectAll",
        icon: "ri-check-double-line",
        label: t("markdown.editor.contextMenu.selectAll"),
        shortcut: "Ctrl+A",
      });
    }
    result.push({ items: clipboardItems });

    result.push({
      items: [
        {
          id: "edit:undo",
          icon: "ri-arrow-go-back-line",
          label: t("markdown.editor.contextMenu.undo"),
          shortcut: "Ctrl+Z",
          disabled: !ctx.canUndo,
        },
        {
          id: "edit:redo",
          icon: "ri-arrow-go-forward-line",
          label: t("markdown.editor.contextMenu.redo"),
          shortcut: "Ctrl+Y",
          disabled: !ctx.canRedo,
        },
      ],
    });
  }

  if (!ctx.table && !ctx.hasSelection && !ctx.codeBlock) {
    const insertItems = [];
    if (allowed("table")) {
      insertItems.push({
        id: "format:table",
        icon: "ri-table-line",
        label: t("markdown.editor.toolbar.table"),
      });
    }
    if (allowed("codeBlock")) {
      insertItems.push({
        id: "format:codeBlock",
        icon: "ri-code-box-line",
        label: t("markdown.editor.toolbar.codeBlock"),
      });
    }
    if (allowed("details")) {
      insertItems.push({
        id: "format:details",
        icon: "ri-expand-up-down-line",
        label: t("markdown.editor.toolbar.details"),
      });
    }
    if (allowed("math")) {
      insertItems.push({
        id: "format:math",
        icon: "ri-functions",
        label: t("markdown.editor.toolbar.math"),
      });
    }
    insertItems.push({
      id: "format:hr",
      icon: "ri-separator",
      label: t("markdown.editor.contextMenu.hr"),
    });
    if (insertItems.length) {
      result.push({ items: insertItems });
    }
  }

  if (!ctx.table?.scope) {
    result.push({
      items: [
        {
          id: "view:sourceMode",
          icon: "ri-code-s-slash-line",
          label: t("markdown.editor.sourceMode"),
          checked: ctx.mode === "source",
          shortcut: "Ctrl+E",
        },
      ],
    });
  }

  return result;
});

function handleSelect(id) {
  if (!context.value) return;
  emit("action", { id, context: context.value });
}

function triggerQuick(id) {
  const ctx = context.value;
  menu.value?.close();
  if (ctx) emit("action", { id, context: ctx });
}

async function open(nextContext) {
  context.value = nextContext;
  await nextTick();
  if (context.value !== nextContext) return;
  const target = nextContext.anchorRect ?? {
    left: nextContext.clientX,
    right: nextContext.clientX,
    top: nextContext.clientY,
    bottom: nextContext.clientY,
    width: 0,
    height: 0,
  };
  void menu.value?.show(target);
}

function close() {
  menu.value?.close();
}

defineExpose({ open, close });
</script>
