/**
 * In the macOS app the window has no title bar: its three buttons sit on the page, which leaves them room (`titlebar` on <html>, see
 * style.css) and is what one drags to move the window. In full screen the buttons go, and so does the room.
 */
interface Overlay extends EventTarget { visible: boolean }
export function followTitleBar(overlay = windowNavigator().windowControlsOverlay, root = document.documentElement): void {
  if (!overlay) return;
  const apply = () => root.classList.toggle("titlebar", overlay.visible);
  overlay.addEventListener("geometrychange", apply);
  apply();
}

/** A frame (lib/frames.ts) has no window buttons of its own: they are the window's. */
function windowNavigator(): { windowControlsOverlay?: Overlay } {
  try {
    return (window.parent ?? window).navigator as never;
  } catch {
    return navigator as never;
  }
}

/** The page runs in Maalem's desktop app (Electron names itself in the user agent): only there can it take ⌘N and ⌃Tab, which a browser keeps for itself. */
export const inDesktopApp = typeof navigator !== "undefined" && /\bElectron\//.test(navigator.userAgent);
/** macOS (or iOS): shortcuts take ⌘ there, Ctrl elsewhere (Ctrl+N moves the cursor in a Mac text field). */
export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
/** How a shortcut's modifier is written for this platform. */
export const modKey = isMac ? "⌘" : "Ctrl+";
