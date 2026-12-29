<template>
  <a
    v-if="external || preview"
    :href="resolvedHref"
    target="_blank"
    rel="noopener noreferrer"
    class="btn btn-primary"
    :class="buttonClass"
    @click="emit('activate', $event)"
  >
    <span>{{ label }}</span>
    <i
      :class="external ? 'ri-external-link-line' : 'ri-arrow-right-line'"
      aria-hidden="true"
    ></i>
  </a>
  <RouterLink
    v-else
    :to="action.href"
    class="btn btn-primary"
    :class="buttonClass"
    @click="emit('activate', $event)"
  >
    <span>{{ label }}</span>
    <i class="ri-arrow-right-line" aria-hidden="true"></i>
  </RouterLink>
</template>

<script setup>
import { computed } from "vue";
import { useRouter } from "vue-router";
import { useLocale } from "@/i18n";
import { isExternalAnnouncementHref } from "../../../../shared/announcements.js";

const props = defineProps({
  action: { type: Object, required: true },
  preview: Boolean,
  buttonClass: { type: [String, Array], default: "" },
});
const emit = defineEmits(["activate"]);
const router = useRouter();
const { t } = useLocale();

const external = computed(() => isExternalAnnouncementHref(props.action.href));
const label = computed(
  () => props.action.label || t("announcements.actionDefaultLabel"),
);
const resolvedHref = computed(() =>
  external.value ? props.action.href : router.resolve(props.action.href).href,
);
</script>
