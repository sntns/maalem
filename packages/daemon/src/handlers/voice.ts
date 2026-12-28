import { forbidden, isAdminRole, notFound } from "@maalem/protocol";
import { errMsg } from "../session-emit.js";
import type { Handlers } from "./types.js";

/** Dictation: the page records, this machine writes. */
export const voiceHandlers: Handlers<"voice_warm" | "voice_audio" | "voice_install"> = {
  voice_warm(_m, { app }) {
    app.extHost.speech()?.warm();
  },
  async voice_audio(m, { app, ws, reply }) {
    try {
      const text = await app.dictation.receive(ws, m, app.wordsFor(ws));
      reply({ t: "voice_text", id: m.id, ...(text === undefined ? {} : { text }) });
    } catch (e) {
      reply({ t: "voice_text", id: m.id, error: errMsg(e) });
    }
  },
  async voice_install(_m, { app, me }) {
    // hundreds of megabytes on the daemon's disk
    if (!isAdminRole(me.role)) throw forbidden("only an admin can install the speech model on this machine");
    const speech = app.extHost.speech();
    if (!speech) throw notFound("dictation is not available on this machine");
    await speech.install();
  },
};
