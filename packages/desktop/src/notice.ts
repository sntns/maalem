/**
 * A notification of the app's own, at the bottom right of a window, in place of the system's grey boxes (updates). What it looks
 * like only; the view that carries it is `notice-view.ts`. No Electron here.
 */
export interface Notice {
  type: "info" | "error";
  message: string;
  detail?: string;
  /** Release notes as plain text (`plainNotes`): its "• " lines are drawn as a list. */
  notes?: string;
  /** The first one is the main one. */
  buttons: string[];
  /** A download under way: 0 to 1. */
  progress?: number;
  closeLabel: string;
}

export const NOTICE_WIDTH = 420;

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const notesHtml = (notes: string) =>
  notes
    .split("\n")
    // the compare link is a long address nobody can click here: "Notes" opens the page
    .filter((l) => l.trim() && !l.startsWith("Full Changelog"))
    .map((l) => (/^\s*• /.test(l) ? `<p class="item">${escape(l.replace(/^\s*• /, ""))}</p>` : `<p>${escape(l)}</p>`))
    .join("");

export const percent = (part: number) => Math.round(Math.max(0, Math.min(1, part)) * 100);

/** A page of the app's, which says what was clicked on its console (it has no other way to the app) and how tall it is. */
export function noticeHtml(n: Notice): string {
  const icon = n.type === "error"
    ? '<svg class="icon error" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.1"/></svg>'
    : '<svg class="icon" viewBox="0 0 24 24"><path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14"/></svg>';
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>
html,body{margin:0;background:transparent;overflow:hidden;font:13px/1.45 system-ui;color:#d4d4d8;user-select:none}
#card{margin:10px;background:#18181b;border:1px solid #3f3f46;border-radius:10px;box-shadow:0 4px 9px #0007;padding:12px 14px}
header{display:flex;gap:10px;align-items:flex-start}
.icon{width:18px;height:18px;flex:none;margin-top:1px;fill:none;stroke:#60a5fa;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.icon.error{stroke:#f87171}
h1{all:unset;flex:1;font-weight:600;color:#fafafa;overflow-wrap:anywhere}
button{all:unset;cursor:pointer;border-radius:6px}
#close{color:#a1a1aa;width:20px;height:20px;text-align:center}
#close:hover,#close:focus-visible{background:#27272a;color:#fafafa}
.body{padding-left:28px}
.detail{margin:4px 0 0;color:#a1a1aa;white-space:pre-line;overflow-wrap:anywhere;max-height:96px;overflow:auto;user-select:text}
.notes{margin-top:8px;border-top:1px solid #27272a;padding-top:6px;max-height:140px;overflow:auto;color:#a1a1aa;font-size:12px;overflow-wrap:anywhere}
.notes p{margin:4px 0}.notes p.item{margin:2px 0;padding-left:14px;text-indent:-10px}.item::before{content:"•";display:inline-block;width:10px;text-indent:0}
.bar{height:4px;margin-top:10px;border-radius:2px;background:#27272a;overflow:hidden}
#fill{height:100%;background:#3b82f6;transition:width .3s}
#percent{margin-top:4px;color:#a1a1aa;font-size:12px}
.buttons{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;margin-top:12px}
.buttons button{padding:4px 12px;background:#27272a;color:#e4e4e7}
.buttons button:hover{background:#3f3f46}
.buttons button.main{background:#2563eb;color:#fff}.buttons button.main:hover{background:#1d4ed8}
.buttons button:focus-visible,#close:focus-visible{outline:2px solid #60a5fa;outline-offset:1px}
</style><div id="card" role="dialog" aria-label="${escape(n.message)}"><header>${icon}<h1>${escape(n.message)}</h1><button id="close" title="${escape(n.closeLabel)}" aria-label="${escape(n.closeLabel)}">✕</button></header><div class="body">${
    n.detail ? `<p class="detail">${escape(n.detail)}</p>` : ""}${
    n.notes?.trim() ? `<div class="notes">${notesHtml(n.notes)}</div>` : ""}${
    n.progress === undefined ? "" : `<div class="bar"><div id="fill" style="width:${percent(n.progress)}%"></div></div><div id="percent">${percent(n.progress)} %</div>`}${
    n.buttons.length ? `<div class="buttons">${n.buttons.map((b, i) => `<button data-n="${i}"${i ? "" : ' class="main"'}>${escape(b)}</button>`).join("")}</div>` : ""
  }</div></div><script>
for (const b of document.querySelectorAll("[data-n]")) b.onclick = () => console.log("button:" + b.dataset.n);
document.getElementById("close").onclick = () => console.log("close");
onkeydown = (e) => e.key === "Escape" && console.log("close");
console.log("height:" + (document.getElementById("card").offsetHeight + 20));
</script>`;
}
