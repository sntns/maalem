/** The few pages of the website: one card whose title says where one is (no logo nor name floating above it), plain HTML, no scripts of their own except the signed-in page's `app.js`. */

// The application's own colours (packages/ui/src/style.css), so that signing in does not look like another product
const STYLE = `
:root{--bg:#191917;--card:#22221f;--line:#343431;--text:#f5f4f0;--muted:#a3a29b;--accent:#73726b;--btn:#efeeea;--btn-text:#1f1f1d;--code:#2b2b27}
@media(prefers-color-scheme:light){:root{--bg:#fff;--card:#fff;--line:#e8e7e3;--text:#1f1f1d;--muted:#73726b;--accent:#a3a29b;--btn:#1f1f1d;--btn-text:#fafafa;--code:#f3f2ee}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:1.5rem;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text);background:var(--bg)}
.card{width:100%;max-width:26rem;padding:1.75rem;border:1px solid var(--line);border-radius:1rem;background:var(--card)}
h1{margin:0 0 .75rem;font-size:1.3rem;line-height:1.3}
p{margin:.6rem 0;color:var(--text)}
.muted,.tag{color:var(--muted)}
.tag{margin:0 0 1.25rem;font-size:.95rem}
a{color:var(--muted)}
.btn,button{display:inline-flex;align-items:center;justify-content:center;gap:.55rem;min-height:2.6rem;padding:.55rem 1.1rem;border:0;border-radius:.6rem;background:var(--btn);color:var(--btn-text);font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.btn:hover,button:hover{filter:brightness(1.07)}
.btn:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.btn svg{width:1.2rem;height:1.2rem;fill:currentColor}
.cta{margin-top:1.25rem}.card>:last-child{margin-bottom:0}.cta .btn{width:100%}
code{padding:.1rem .4rem;border-radius:.3rem;background:var(--code);font:.92em ui-monospace,SFMono-Regular,Menlo,monospace}
`;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The GitHub mark, for the sign-in button */
export const GITHUB_MARK = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>`;

export function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#191917"><title>${esc(title)}</title>
<style>${STYLE}</style></head>
<body><main class="card"><h1>${esc(title)}</h1>${body}</main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": "default-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'", "x-content-type-options": "nosniff" } });
}
