import { createSSRApp, h, type Component } from "vue";
import { renderToString } from "vue/server-renderer";
import { i18n } from "@/i18n";

/**
 * What a component draws, as HTML. Rendered on the server side of Vue, so no DOM and no extra dependency: enough to check
 * what appears for a given state, not what a click does.
 */
export function render(component: Component, props: Record<string, unknown> = {}, slots: Record<string, (p: never) => unknown> = {}): Promise<string> {
  return renderToString(createSSRApp({ render: () => h(component, props, slots) }).use(i18n));
}
