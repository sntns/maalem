import { ref } from "vue";

/** The picture shown large over the page (App.vue draws it). */
export const lightbox = ref<string | null>(null);
/** A picture, a dialog or a menu is on top of the page: Escape and Enter are for it. */
export const covered = () => !!lightbox.value || !!document.querySelector("[role='dialog'], [role='alertdialog'], [role='menu'], [role='listbox']");
export const openImage = (src: string) => (lightbox.value = src);
