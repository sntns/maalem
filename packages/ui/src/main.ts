import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "vue-sonner/style.css";
import "./style.css";

import { i18n } from "./i18n";
import { followTheme } from "./lib/theme";
import { framed } from "./lib/frames";
import { followKeyboard } from "./lib/keyboard";
import { followTitleBar } from "./lib/titlebar";

followTitleBar();
if (!framed) followKeyboard(); // a frame is sized by the page around it
followTheme();
createApp(App).use(createPinia()).use(i18n).mount("#app");
