<template>
  <div
    v-if="progressLoading"
    class="pointer-events-none fixed inset-x-0 top-0 z-progress h-1 animate-pulse bg-primary motion-reduce:animate-none"
    aria-hidden="true"
  />
</template>

<script setup>
import { useNavigationFeedback } from "@/core/composables/useNavigationFeedback";
import { useNavigationToast } from "@/core/composables/useNavigationToast";

const feedback = useNavigationFeedback();
const { progressLoading } = feedback;
useNavigationToast(feedback);
</script>
