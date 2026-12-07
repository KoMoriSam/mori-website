<template>
  <AmbientCanvas :config="config" />
</template>

<script setup>
import AmbientCanvas from "@/ui/display/AmbientCanvas.vue";
import { createAuroraGinkgo } from "@/core/utils/ambient-backdrop";

const config = {
  createEffect: createAuroraGinkgo,
  initialTime: 7,
  speed: 1,
  strength: 0.72,
  lightMultiplier: 1.4,
  effectOptions: { desktopOffset: 0.15 },
};
</script>