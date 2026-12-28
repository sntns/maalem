import { defineUiExtension } from "@maalem/ext-api";
import { ForgePanel, hostedHere } from "@maalem/ext-forge/ui";

export default defineUiExtension({
  id: "gitlab",
  activate(api) {
    api.activityItem({ id: "gitlab", label: "Merge requests", icon: "git-merge", view: ForgePanel, order: 31, when: hostedHere(api) });
  },
});
