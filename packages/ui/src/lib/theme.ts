/**
 * Dark or light (`ui.theme`): the `dark` class of the page, from which every colour follows (style.css, the code's
 * `light-dark()`). The choice is remembered in the browser, so that the pages shown before the settings arrive
 * (sign-in, loading) have it too.
 */
import { ref } from "vue";
import { nativeBridge } from "./nativenotify";

export type ThemeChoice = "dark" | "light" | "system";
const KEY = "maalem.theme";

export const isDark = (choice: ThemeChoice, systemDark: boolean): boolean => (choice === "system" ? systemDark : choice !== "light");

const media = () => window.matchMedia("(prefers-color-scheme: dark)");
let current: ThemeChoice = "dark";
/** What is painted now, for what cannot read it from the style sheet. */
export const dark = ref(true);

function paint(): void {
  dark.value = isDark(current, media().matches);
  document.documentElement.classList.toggle("dark", dark.value);
  // The Android app: what is behind its status and navigation bars is native. An app that cannot paint it light
  // keeps it dark, and so keeps its light icons.
  const app = (window as { MaalemApp?: { setDark(dark: boolean): void } }).MaalemApp;
  const bars = nativeBridge()?.nativePromise("SystemBars", "setStyle", { style: dark.value || !app ? "DARK" : "LIGHT" }).catch(() => {});
  // after the bars: setting their style paints the window behind them with the Android theme's colour
  const behind = () => app?.setDark(dark.value);
  if (bars) void bars.then(behind);
  else behind();
}

export function setTheme(choice: ThemeChoice): void {
  current = choice;
  localStorage.setItem(KEY, choice);
  paint();
}

/** Called once, before the page is drawn. */
export function followTheme(): void {
  const saved = localStorage.getItem(KEY);
  current = saved === "light" || saved === "system" ? saved : "dark";
  media().addEventListener("change", paint);
  paint();
}
