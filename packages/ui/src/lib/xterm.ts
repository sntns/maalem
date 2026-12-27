import { FitAddon } from "@xterm/addon-fit";
import { Terminal, type ITerminalOptions } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

/** What the shell panel and the VM's serial console share: a terminal that looks like the page and follows its settings. */

export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const toBase64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

/** xterm draws in pixels: derive them from the page's zoom (root font size) and follow the code font. */
function typeface() {
  const root = getComputedStyle(document.documentElement);
  return {
    fontSize: Math.round((parseFloat(root.fontSize) || 16) * 0.75), // text-xs, like the other code views: 12px at 100%
    fontFamily: root.getPropertyValue("--font-mono") || "ui-monospace, Menlo, monospace",
  };
}

/** The page's colours, as the terminal can read them (it does not know `oklch`). */
function colors() {
  const css = getComputedStyle(document.body);
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const rgb = (color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${g}, ${b})`;
  };
  return { background: rgb(css.backgroundColor), foreground: rgb(css.color) };
}

/** A terminal opened in `host`. `dispose` it when done: it stops following the page and the size of `host`. */
export function openTerminal(host: HTMLElement, options: ITerminalOptions = {}) {
  const term = new Terminal({
    cursorBlink: true,
    scrollback: 5000,
    ...typeface(),
    theme: colors(),
    minimumContrastRatio: 4.5, // the usual terminal colours are made for a dark background
    ...options,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(host);
  /** Only while shown: xterm cannot measure a cell on a hidden or detached element. */
  const refit = () => {
    if (!host.clientWidth) return;
    const next = typeface();
    if (term.options.fontSize !== next.fontSize) term.options.fontSize = next.fontSize;
    if (term.options.fontFamily !== next.fontFamily) term.options.fontFamily = next.fontFamily;
    fit.fit();
  };
  const resized = new ResizeObserver(refit);
  resized.observe(host);
  // The zoom and code font settings are applied to the root element's style, the theme to its class.
  const restyled = new MutationObserver(() => {
    term.options.theme = colors();
    refit();
  });
  restyled.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
  return {
    term,
    refit,
    dispose() {
      resized.disconnect();
      restyled.disconnect();
      term.dispose();
    },
  };
}
