<template>
  <div v-if="error" class="alert alert-error alert-soft sm:alert-horizontal" role="alert">
    <i class="ri-error-warning-line shrink-0 text-lg" aria-hidden="true"></i>
    <span class="min-w-0 flex-1">{{ error }}</span>
  </div>
  <p v-if="loading" class="flex items-center gap-2 py-8 text-sm text-base-content/65" role="status">
    <span class="loading loading-spinner loading-sm"></span>{{ t("admin.loading") }}
  </p>
  <p v-else-if="empty" class="py-8 text-center text-sm text-base-content/65">
    {{ t("admin.empty") }}
  </p>
</template>

<script setup>
import { useLocale } from "@/i18n";

defineProps({ loading: Boolean, error: String, empty: Boolean });
const { t } = useLocale();
</script>
