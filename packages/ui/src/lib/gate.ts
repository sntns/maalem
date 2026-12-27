import { wizardOpen } from "@/lib/onboarding";
import type { useMaalem } from "@/stores/maalem";

/** Is there no workspace to show (still loading, none yet, or the setup wizard is up)? Desktop and phone ask the same. */
export const gated = (store: Pick<ReturnType<typeof useMaalem>, "workspacesLoaded" | "workspaces">): boolean => !store.workspacesLoaded || wizardOpen.value || !store.workspaces.length;
