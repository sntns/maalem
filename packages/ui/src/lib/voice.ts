import { toast } from "vue-sonner";
import { t } from "@/i18n";
import { useMaalem } from "@/stores/maalem";
import { createDictation } from "./dictation";
import { record } from "./recorder";

/** The page's one dictation: one microphone, whichever composer asked for it. */
export const dictation = createDictation({
  record,
  write: (samples, wanted) => useMaalem().writeDown(samples, wanted),
  warm: () => useMaalem().warmSpeech(),
  trouble: (what) => void (what === "nothing" ? toast(t("dictation.nothing")) : toast.error(t(`dictation.${what}`))),
});
