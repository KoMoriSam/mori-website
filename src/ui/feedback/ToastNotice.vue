<script setup>
import { onBeforeUnmount, useSlots, watch } from "vue";
import { CORNER_POSITION } from "@/core/constants/toast";
import { useToast } from "@/core/composables/useToast";

const props = defineProps({
  visible: { type: Boolean, default: false },
  title: { type: String, default: "" },
  message: { type: String, default: "" },
  icon: { type: String, default: "" },
  iconClass: { type: String, default: "" },
  type: { type: String, default: "plain" },
  position: { type: String, default: CORNER_POSITION },
  closable: { type: Boolean, default: undefined },
  actions: { type: Array, default: () => [] },
});

const emit = defineEmits(["dismiss"]);
const slots = useSlots();
const toast = useToast();
const noticeKey = Symbol("toast-notice");
let handle = null;

const close = () => {
  if (!handle) return;
  const current = handle;
  handle = null;
  current.close();
};

const buildOptions = () => ({
  key: noticeKey,
  type: props.type,
  title: props.title,
  message: props.message,
  body: slots.default ? () => slots.default() : null,
  icon: props.icon || undefined,
  iconClass: props.iconClass,
  position: props.position,
  closable: props.closable,
  actions: props.actions,
  ariaLabel: props.title,
  onDismiss: () => {
    handle = null;
    emit("dismiss");
  },
});

watch(
  () => [
    props.visible,
    props.title,
    props.message,
    props.icon,
    props.iconClass,
    props.type,
    props.position,
    props.closable,
    props.actions,
  ],
  ([show]) => {
    if (!show) {
      close();
      return;
    }
    const options = buildOptions();
    if (handle) handle.update(options);
    else handle = toast.notice(options);
  },
  { immediate: true },
);

onBeforeUnmount(close);
</script>

<template><span v-if="false"></span></template>
