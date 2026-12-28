import { onBeforeUnmount, onMounted, ref, type Ref } from "vue";

/** The time, read again every `every` ms while the component is there and the page is looked at: for what says "since when". */
export function useClock(every: number): Ref<number> {
  const now = ref(Date.now());
  const read = () => document.visibilityState === "visible" && (now.value = Date.now());
  let timer: ReturnType<typeof setInterval>;
  onMounted(() => {
    timer = setInterval(read, every);
    document.addEventListener("visibilitychange", read);
  });
  onBeforeUnmount(() => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", read);
  });
  return now;
}
