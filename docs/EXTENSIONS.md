# Extensions

Maalem is customised through extensions. Claude Code (an agent) and the Android emulator (a view of a session) are
extensions themselves: they use the same API as any third-party one.

## Layout

```
extensions/
  api/          @maalem/ext-api: the types an extension is written against
  claude-code/  agent: Claude Code through its ACP adapter
  acp-custom/   agents: any ACP-speaking CLI, declared in config.json
  android/      session view: adb + emulator (daemon half and UI half)
  vm/           session view: screen (VNC) and serial consoles of running QEMU machines (admins only)
  terminal/     session view: a shell (pty) in the session's worktree, xterm.js (admins only, not confined)
  voice/        dictation: writes down speech on the daemon's machine (daemon half only)
  git/          Left column entry: commit graph of the workspace repositories, messages, diffs, blame
  forge/        shared library (not an extension): pull request model, daemon handlers, the panel
  github/       Left column entry (*Pull requests*): pull requests through the `gh` CLI
  gitlab/       Left column entry (*Merge requests*): merge requests through the GitLab REST API
```

An extension has up to two halves:

- **daemon half** (`DaemonExtension`): runs inside the daemon process. Contributes agents, message handlers and HTTP routes.
- **UI half** (`UiExtension`): runs in the browser. Contributes views of a session and tabs of the Overview, talks to its daemon half.

## Contribution points

| Where | What | How |
| --- | --- | --- |
| daemon | agent | `agents: [AgentProvider]`: id, label, `launch({cwd})` (command + args + env), optional `availability()`, `clientCapabilities`, `quota` |
| daemon | CI | `ci: CiAccess`: what a forge runs for a pull request or the default branch (`place`, `repo`, `run`, `log`, `rerun`). Read by the CI tab, the Pull request tab and the follow-up |
| daemon | speech | `speech: SpeechAccess`: writes down what people dictate (`state`, `warm`, `install`, `listen`: what one person says, whose text is asked for again as it grows). The composer shows its microphone only when an extension contributes it; the first one is used |
| daemon | settings | `settings: [SettingDef]`: typed settings (boolean, number, string, enum) shown in the settings page; keys start with `<id>.`; read in the UI with `api.setting(key)` |
| daemon | messages | `handlers: { type: (data, req) => … }`, answered with `req.reply(type, data)` |
| daemon | scope | in a handler, `req.repos()` and `req.sessionDirs(id)` return only the page's workspace (`req.workspaceId`); `req.delivery(repoId, branch)` applies the checks gate and writes the audit entry when an action lands a branch |
| daemon | HTTP | `routes: { name: (req, res, user) => … }` served at `GET /api/ext/<id>/<name>` (authenticated) |
| UI | View of a session | `api.previewTab({ id, label, component, order, adminOnly })`: a view of the selected session, a tab of the row under its title (the workspace chooses which are in the row; the others are named in "More"). `adminOnly: true` when your daemon half refuses its messages to a member: a member is not shown the tab |
| Daemon | View relevance | `previews: { <tab id>: (dirs) => boolean }`: tells which view to open first when none was chosen; it never shows or hides a tab; a tab without a detector, or whose detector throws (logged), is never the one picked |
| UI | Tab of the Overview | `api.activityItem({ id, label, icon, order, panel, view, badge })`: a tab of the Overview, for what belongs to the workspace. `view` (full page) shows in the main area; with only a `panel` (compact list) that is what shows there. On a phone the "More" sheet lists it, `panel` first. `icon` is a name from the host's set (`git-branch`, `git-pull-request`, `git-merge`, `smartphone`, `package`, `puzzle`…), `badge` a reactive number. `api.openView()` opens the view from the panel. The reader can reorder (drag), hide (right-click) and jump with ⌘/Ctrl+1…9 |
| UI | channel | `api.send(type, data)` / `api.on(type, handler)` |

The UI never talks to an extension other than through the generic `{ t: "ext", ext, type, data }` message, so the
protocol does not change when an extension is added. An agent must speak ACP over stdio; nothing else is assumed.
Sessions remember their agent (`sessions.agent`); sessions from before extensions are Claude Code.

## GitHub and GitLab

Both are thin adapters (`ForgeAdapter`, `extensions/forge/src/model.ts`) behind the same daemon handlers and the same panel.
- **GitHub** uses `gh api` on the daemon's machine: sign in there with `gh auth login`. Nothing is stored by Maalem.
- **GitLab** uses the REST API with a personal access token (scope `api`) in the daemon's environment: `GITLAB_TOKEN=... bun run start`.
  Self-hosted instances must be listed: `"extensions": { "config": { "gitlab": { "hosts": ["git.example.org"] } } }`.
  GitLab has no "request changes" verdict (the button is hidden) and no rebase merge.
- Everyone signed in can read, comment (also on diff lines) and approve; merging and closing are admin-only. All of it acts with the
  machine's account, so comments are signed with the person's name ("Posté depuis Maalem par ...").

## Enabling and disabling

`<data dir>/config.json` (default `~/.maalem/config.json`), read when the daemon starts:

```json
{
  "extensions": {
    "disable": ["android"],
    "external": ["my-extension"],
    "config": {
      "acp-custom": {
        "agents": [{ "id": "gemini", "label": "Gemini CLI", "command": "gemini", "args": ["--experimental-acp"] }]
      }
    }
  }
}
```

`bun run e2e:acp-agent` is a working example: it declares `packages/daemon/fixtures/scripted-agent.ts` (a minimal ACP agent with no model) and drives a full session through it. Built-in extensions load unless listed in `disable`. An extension that fails to load is reported in the daemon's log and to the page.

## Built-in extensions

Create `extensions/<id>/` with a `package.json` (exports `./daemon`, and `./ui` if it has a UI half), add it to the
daemon's dependencies and to `packages/daemon/src/builtin.ts` (and `packages/ui/src/extensions/builtin.ts` for the UI
half). Run `bun install`. A built-in UI half may import the app's own pieces (`@/components/ui/*`, `SelectMenu`, `Markdown`, `HighlightedLine`, `UnifiedDiff`, `@/lib/utils`, `@/lib/diff`, `@/lib/highlight`, `@/lib/xterm`, `@/i18n`), never its stores; an external extension gets only what `UiApi` gives. Tailwind scans `extensions/`.

## External extensions

Folder `<data dir>/extensions/<id>/`:

```
manifest.json   { "id", "name", "version", "description"?, "daemon"?: "daemon.mjs", "ui"?: "ui.js" }
daemon.mjs      default export of a DaemonExtension (plain JavaScript)
ui.js           default export of a UiExtension; gets Vue from `api.vue` (it cannot import "vue")
```

A working example is in [`docs/examples/hello-extension`](examples/hello-extension).

**Trust model.** The daemon half runs with the daemon's privileges (files, processes, network, the data directory);
the UI half runs in the signed-in user's page. Nothing is sandboxed. An external extension is therefore only
loaded when its id is listed in `extensions.external`, which only someone with access to the daemon's machine can do.
Only install code you would run yourself. A failing extension is reported (with its error) and skipped; it does not stop the daemon.

## Not built yet

Extension-contributed commands, editor tabs or event renderers; icons for the left column beyond the host's set; hot reload (restart the daemon);
install/update from a registry; sandboxing; per-extension permissions.
