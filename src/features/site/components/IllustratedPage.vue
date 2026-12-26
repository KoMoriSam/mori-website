<template>
  <main
    class="flex-1 flex flex-col md:flex-row mx-12 my-12 items-start md:items-center justify-center md:justify-evenly gap-12"
  >
    <figure class="relative m-0 p-0" @click="onHandleClick">
      <ContentImage
        :src="imageSrc"
        :alt="imageAlt"
        sizes="(min-width: 1024px) 192px, 104px"
        layout="fill"
        class="h-48 w-26 rounded-lg lg:h-72 lg:w-48 lg:basis-3xs"
      />
    </figure>
    <div class="divider md:divider-horizontal m-0 p-0"></div>
    <section class="prose lg:prose-xl lg:basis-3xl">
      <h2 class="font-serif">{{ title }}</h2>
      <p>{{ description }}</p>
      <slot></slot>
    </section>
  </main>
  <Footer />
</template>

<script setup>
import { ref } from "vue";
import ContentImage from "@/ui/display/ContentImage.vue";
import Footer from "@/features/site/components/Footer.vue";

defineProps({
  imageSrc: {
    type: String,
    required: false,
  },
  imageAlt: {
    type: String,
    default: "Image",
  },
  title: {
    type: String,
    required: false,
  },
  description: {
    type: String,
    required: false,
  },
});

import { TOAST_ICONS } from "@/core/constants/toast";
import { EASTER_EGGS } from "@/features/site/easter";

import { useToast } from "@/core/composables/useToast";
const toast = useToast();

import { useClickLimit } from "@/core/composables/useClickLimit";
const { handleClick } = useClickLimit({
  maxClicks: 10,
});

const randomContent = ref("");
const showRandomContent = () => {
  randomContent.value =
    EASTER_EGGS[Math.floor(Math.random() * EASTER_EGGS.length)];
  toast.add(randomContent.value, {
    icon: TOAST_ICONS.star,
    duration: 1500,
    position: "center",
  });
};

// 点击事件
const onHandleClick = () => {
  handleClick(showRandomContent);
};
</script>
