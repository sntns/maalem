<script setup lang="ts">
// The frame every full page shares (workspace, settings, team, usage, tasks, messages, history…): a title with its actions, one line
// of context, the tabs if any, then the sections (`PageSection`), all on one column. Pages differ by what they put inside, not by how
// they are laid out.
import { ArrowLeft } from "@lucide/vue";
import { inject } from "vue";
import { useI18n } from "vue-i18n";
import { Button } from "@/components/ui/button";
import { isMobile } from "@/lib/mobile";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

withDefaults(
  defineProps<{
    title?: string;
    /** The line under the title. */
    context?: string;
    /** An arrow before the title: to the session, or where the function says. */
    back?: boolean | (() => void);
    /** The page keeps its title in place and its content scrolls by itself (a conversation). */
    fill?: boolean;
  }>(),
  { title: "", context: "", back: false, fill: false },
);
const store = useMaalem();
const { t } = useI18n();
/** Drawn under the Overview's own title and tabs: no bar of the window to keep clear, and the same left edge as them. */
const framed = inject("overview", false);
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <!-- keeps the page clear of the window's buttons, and of the one that shows the column again -->
    <div v-if="!framed" class="window-empty" />
    <div data-page-scroll :class="cn('relative min-h-0 flex-1', fill ? 'flex flex-col' : 'overflow-y-auto')">
      <div :class="cn('w-full max-w-[50.5rem]', framed ? 'px-5 pt-5' : 'page-top mx-auto px-4 md:px-6', fill ? 'flex min-h-0 flex-1 flex-col' : 'pb-16')">
        <header v-if="title || context || back || $slots.title || $slots.actions || $slots.context || $slots.tabs">
          <div class="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-2">
            <!-- a phone has its own way back above the page -->
            <Button v-if="back && (!isMobile || typeof back === 'function')" size="icon" variant="ghost" class="-ml-2 size-8" :title="t('common.back')" :aria-label="t('common.back')" @click="typeof back === 'function' ? back() : (store.view = { kind: 'session' })"><ArrowLeft class="size-4" /></Button>
            <slot name="title"><h1 class="min-w-0 flex-1 truncate text-[1.3125rem] font-semibold tracking-tight">{{ title }}</h1></slot>
            <div v-if="$slots.actions" class="ml-auto flex items-center gap-2 max-md:w-full"><slot name="actions" /></div>
          </div>
          <p v-if="context || $slots.context" class="mt-0.5 text-[0.84375rem] leading-relaxed text-muted-foreground"><slot name="context">{{ context }}</slot></p>
          <slot name="tabs" />
        </header>
        <slot />
      </div>
    </div>
  </div>
</template>
