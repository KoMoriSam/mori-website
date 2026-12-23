<template>
  <ContentPage
    :title="t('games.title')"
    :description="t('games.description')"
    :metas-label="t('games.info')"
  >
    <template #meta>
      <span class="inline-flex items-center gap-1.5">
        <i class="ri-gamepad-line" aria-hidden="true"></i>
        {{ t("games.count", { count: GAMES.length }) }}
      </span>
    </template>
    <section
      class="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 xl:gap-6"
      :aria-label="t('games.available')"
    >
      <CatalogCard
        v-for="game in GAMES"
        :key="game.id"
        :to="canEnter(game.id) ? { name: game.name } : null"
        :role="canEnter(game.id) ? undefined : 'button'"
        :tabindex="canEnter(game.id) ? undefined : 0"
        :class="
          isPaused(game.id)
            ? 'cursor-pointer border-warning/40 hover:border-warning/65 [&_[data-card-motion=actions]_.text-primary]:text-warning [&_[data-card-motion=cover]_img]:opacity-65 [&_[data-card-motion=cover]_img]:grayscale'
            : ''
        "
        :title="t(game.titleKey)"
        :cover="{
          src: game.cover,
          icon: game.icon,
          class: 'min-h-44 flex-1 sm:min-h-56',
        }"
        layout="responsive"
        :action="actionLabel(game.id)"
        @click="onCardClick(game)"
        @keydown.enter="onCardKeydown($event, game)"
        @keydown.space="onCardKeydown($event, game)"
      >
        <template #tags>
          <span
            v-if="isPaused(game.id)"
            class="badge badge-warning badge-sm gap-1 font-medium"
          >
            <i class="ri-tools-line text-xs" aria-hidden="true"></i>
            {{ t("common.moduleMaintenance.badge") }}
          </span>
          <CatalogBadge
            v-for="info in game.metadata"
            :key="info.labelKey"
            :icon="info.icon"
          >
            {{ t(info.labelKey) }}
          </CatalogBadge>
        </template>
        <template #description>
          <template
            v-if="isPaused(game.id) && siteConfig.moduleNotice(game.id)"
          >
            <span class="font-medium text-warning">{{
              siteConfig.moduleNotice(game.id)
            }}</span>
            <span> · </span>
          </template>
          {{ t(game.descriptionKey) }}
        </template>
        <template #meta>
          <span class="flex min-w-0 max-w-full items-center gap-1.5">
            <i class="ri-group-line shrink-0" aria-hidden="true"></i>
            <span class="min-w-0 wrap-break-word">{{
              t("games.playerRange", {
                min: game.minPlayers,
                max: game.maxPlayers,
              })
            }}</span>
          </span>
        </template>
      </CatalogCard>
    </section>
  </ContentPage>
</template>

<script setup>
import CatalogBadge from "@/ui/navigation/CatalogBadge.vue";
import CatalogCard from "@/ui/navigation/CatalogCard.vue";
import ContentPage from "@/features/site/components/ContentPage.vue";
import { moriSession } from "@/features/auth/composables/useMoriAuth";
import { GAMES } from "@/features/games/catalog";
import { useLocale } from "@/i18n";
import { useSiteConfigStore } from "@/core/stores/site-config";

const { t } = useLocale();
const siteConfig = useSiteConfigStore();

const isPaused = (id) => !siteConfig.isModuleEnabled(id);
const canEnter = (id) => siteConfig.isModuleEnabled(id) || moriSession.isAdmin;
const actionLabel = (id) =>
  t(canEnter(id) ? "games.play" : "common.moduleMaintenance.viewDetails");

function onCardClick(game) {
  if (!canEnter(game.id))
    siteConfig.notifyModuleMaintenance(game.id, `/games/${game.id}`);
}

function onCardKeydown(event, game) {
  if (canEnter(game.id)) return;
  event.preventDefault();
  siteConfig.notifyModuleMaintenance(game.id, `/games/${game.id}`);
}
</script>
