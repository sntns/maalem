import { defineUiExtension } from "@maalem/ext-api";
import { ForgePanel, hostedHere } from "@maalem/ext-forge/ui";

export default defineUiExtension({
  id: "github",
  activate(api) {
    api.activityItem({ id: "github", label: "Pull requests", icon: "git-pull-request", view: ForgePanel, order: 30, when: hostedHere(api) });
  },
});
