<script setup lang="ts">
import { CornerLeftUp } from "@lucide/vue";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { parentOf } from "@/lib/sessiontree";
import { useMaalem } from "@/stores/maalem";

/** In a sub-session's header: the session that started it, a link to it (its title when it is still listed, else its id). */
const props = defineProps<{ parentId: string }>();
const { t } = useI18n();
const store = useMaalem();
const parent = computed(() => parentOf({ id: "", parentId: props.parentId }, store.sessions));
const title = computed(() => parent.value?.title ?? store.sessionLabel(props.parentId));
</script>

<template>
  <button v-if="parent" type="button" data-no-drag class="flex min-w-0 shrink items-center gap-1 truncate text-muted-foreground hover:text-foreground hover:underline" :title="t('sessionHeader.openParent')" @click="store.select(parent.id)">
    <CornerLeftUp class="size-3 shrink-0" /><span class="truncate">{{ t("sessionHeader.subSessionOf", { title }) }}</span>
  </button>
  <span v-else class="flex min-w-0 shrink items-center gap-1 truncate text-muted-foreground"><CornerLeftUp class="size-3 shrink-0" /><span class="truncate">{{ t("sessionHeader.subSessionOf", { title }) }}</span></span>
</template>
