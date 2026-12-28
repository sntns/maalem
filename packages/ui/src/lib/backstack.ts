import { backHooks, framed, hosting, shown } from "@/lib/frames";
import { computed, nextTick, onScopeDispose, shallowReactive, watch } from "vue";

/**
 * "Back" on a phone (the Android button or gesture, the browser's own button): what is open is a stack of layers, and the
 * page's history holds one entry per open layer, so that going back closes the one on top instead of leaving Maalem.
 * The Android app relies on `history.state.mdepth` (MainActivity.java): keep the name.
 */
export interface Layer {
  /** The layer on top has the highest. */
  order: number;
  open: () => boolean;
  close: () => void;
}

export interface BackHistory {
  readonly state: unknown;
  pushState(data: unknown, unused: string): void;
  go(delta: number): void;
}

const depthOf = (state: unknown) => (state as { mdepth?: number } | null)?.mdepth ?? 0;

/** Keeps the history as deep as `depth()`. `popped` is to be called on every `popstate`. */
export function createBackStack(history: BackHistory, depth: () => number, closeTop: () => void) {
  // a reloaded page keeps its entries
  let have = depthOf(history.state);
  /** `go` is asynchronous: nothing is pushed until it has landed. */
  let going = false;

  const waiting: (() => void)[] = [];

  /** `run` once no move is in flight: one that lands later cancels a navigation started meanwhile. */
  function settled(run: () => void) {
    if (going) waiting.push(run);
    else run();
  }

  function sync() {
    if (going) return;
    const want = depth();
    if (want < have) {
      going = true;
      history.go(want - have);
      return;
    }
    while (have < want) history.pushState({ ...(history.state as object | null), mdepth: ++have }, "");
  }

  function popped() {
    const before = have;
    have = depthOf(history.state);
    // one layer for each entry the person went back over (none when the move was ours)
    if (!going) for (let i = have; i < before; i++) closeTop();
    going = false;
    sync();
    if (!going) for (const run of waiting.splice(0)) run();
  }

  return { sync, popped, settled };
}

const layers = shallowReactive<Layer[]>([]);
let installed: ReturnType<typeof createBackStack> | undefined;

/** Leaves the page only once the history is still: closing what one clicked in (a menu) moves it. */
export function beforeLeaving(run: () => void): void {
  void nextTick(() => (installed ? installed.settled(run) : run()));
}

/** Something "back" closes, for as long as the caller lives. */
export function useBackLayer(layer: Layer): void {
  layers.push(layer);
  onScopeDispose(() => {
    const i = layers.indexOf(layer);
    if (i >= 0) layers.splice(i, 1);
  });
}

/** Ties the layers to the window's history, while `enabled` (the phone layout). Once, from the root component. */
export function useBackButton(enabled: () => boolean, win: Window = window): void {
  const open = () => (enabled() ? layers.filter((l) => l.open()) : []);
  const closeOwn = () => open().sort((a, b) => b.order - a.order)[0]?.close();
  backHooks.closeTop = closeOwn;
  if (framed) {
    // the history is the host's: it is only told how deep this page is
    watch(() => open().length, (n) => framed!.host.backDepth(framed!.daemon, n), { immediate: true, flush: "post" });
    return;
  }
  // with a frame on screen, "back" is about what is open in it
  const depth = computed(() => (shown.value ? open().length : (hosting?.depth.value ?? 0)));
  const stack = createBackStack(win.history, () => depth.value, () => (shown.value ? closeOwn() : hosting?.closeBack()));
  installed = stack;
  const popped = () => {
    // an older entry may carry the address of another workspace
    const url = win.location.href;
    stack.popped();
    win.history.replaceState(win.history.state, "", url);
  };
  win.addEventListener("popstate", popped);
  onScopeDispose(() => {
    win.removeEventListener("popstate", popped);
    installed = undefined;
  });
  watch(depth, stack.sync, { immediate: true, flush: "post" });
}
