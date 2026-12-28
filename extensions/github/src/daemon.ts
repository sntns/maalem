import { createForgeExtension } from "@maalem/ext-forge";
import { githubAdapter, githubPrNumber } from "./adapter.js";

export default createForgeExtension({
  id: "github",
  name: "GitHub",
  version: "0.1.0",
  description: "Pull requests of the workspace repositories hosted on GitHub: follow, comment (also on lines), review, approve, merge. Uses the gh CLI of the daemon's machine.",
  adapter: githubAdapter(),
  prNumber: githubPrNumber,
  // gh also serves GitHub Enterprise, and an ssh alias (`git@github-work:…`) keeps the name
  ownsHost: (host) => host.includes("github"),
});
