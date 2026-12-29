/** The one notification there is, as a view over the bottom right corner of a window (`notice.ts` draws it). */
import { type BrowserWindow, WebContentsView } from "electron";
import { type Notice, NOTICE_WIDTH, noticeHtml, percent } from "./notice.js";

export function createNotices() {
  let shown: { view: WebContentsView; window: BrowserWindow; height: number; fit: () => void; gone: () => void; answer: (button: number) => void } | undefined;

  /** Takes it off the screen and answers whoever waits for it; -1: closed without a choice. */
  function close(button = -1) {
    const s = shown;
    if (!s) return;
    shown = undefined;
    if (!s.window.isDestroyed()) {
      s.window.off("resize", s.fit);
      s.window.off("closed", s.gone);
      s.window.contentView.removeChildView(s.view);
    }
    s.view.webContents?.close();
    s.answer(button);
  }

  /** A new one takes the place of the old, which counts as closed. */
  function show(window: BrowserWindow, notice: Notice): Promise<number> {
    close();
    return new Promise((resolve) => {
      const view = new WebContentsView({ webPreferences: { partition: "maalem-notice", contextIsolation: true, nodeIntegration: false, sandbox: true } });
      view.setBackgroundColor("#00000000");
      const fit = () => {
        const [width = 0, height = 0] = window.getContentSize();
        view.setBounds({ x: Math.max(0, width - NOTICE_WIDTH), y: Math.max(0, height - s.height), width: Math.min(width, NOTICE_WIDTH), height: s.height });
      };
      const gone = () => close();
      const s = { view, window, height: 1, fit, gone, answer: resolve };
      shown = s;
      view.webContents.on("console-message", (e) => {
        if (shown !== s) return;
        const [what, value] = e.message.split(":");
        if (what === "button") close(Number(value));
        else if (what === "close") close();
        else if (what === "height") {
          s.height = Number(value) || 1;
          fit();
        }
      });
      window.contentView.addChildView(view);
      window.on("resize", fit);
      window.on("closed", gone);
      fit();
      void view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(noticeHtml(notice))}`);
    });
  }

  /** The download's bar, in the notification that has one. */
  function progress(part: number) {
    shown?.view.webContents.executeJavaScript(`{ const f = document.getElementById("fill"); if (f) { f.style.width = "${percent(part)}%"; document.getElementById("percent").textContent = "${percent(part)} %"; } }`).catch(() => {});
  }

  /** Brings it to the window the person looks at. */
  function raise(window: BrowserWindow) {
    const s = shown;
    if (!s || window.isDestroyed()) return;
    if (s.window !== window && !s.window.isDestroyed()) {
      s.window.off("resize", s.fit);
      s.window.off("closed", s.gone);
      s.window.contentView.removeChildView(s.view);
      s.window = window;
      window.on("resize", s.fit);
      window.on("closed", s.gone);
    }
    window.contentView.addChildView(s.view); // on top of the pane too
    s.fit();
    s.view.webContents.focus();
  }

  return { show, progress, close, raise };
}
