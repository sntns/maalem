import { useElementVisibility } from "@vueuse/core";
import { computed, onBeforeUnmount, type Ref, shallowReactive, watch } from "vue";

/**
 * A late or lost connection is said once, where it matters: above the message field while one is on screen (that is what it stops),
 * else at the bottom of the page (App.vue). Nothing else may repeat it.
 */
const composers = shallowReactive(new Set<object>());
export const composerShown = computed(() => composers.size > 0);

/** The field tells whether it can be seen: a folded Transcript, a kept-alive view or another page take it away without unmounting it. */
export function followComposer(el: Ref<HTMLElement | undefined>): void {
  const me = {};
  const visible = useElementVisibility(el);
  watch(visible, (v) => (v ? composers.add(me) : composers.delete(me)), { immediate: true });
  onBeforeUnmount(() => composers.delete(me));
}
