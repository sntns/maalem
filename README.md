<p align="center"><img src="assets/logo/maalem.svg" alt="Maalem" width="96" height="96"></p>

# Maalem

**English** · [Français](README.fr.md)

> **Maalem** is an open-source IDE for teams where you *supervise coding agents instead of coding*: one git worktree per session, live diff review, multi-repo workspaces, approvals, and coordination between sessions, built on the [Agent Client Protocol](https://agentclientprotocol.com) (ACP).
> It runs as a Bun daemon (SQLite) with a Vue web UI and an optional Electron shell.
> Status: early, pre-1.0.

Supervise coding agents (ACP) instead of coding: a session = a git worktree, diff review, coordination between sessions, delivery per task.
Architecture, security and limits: [SPIKE.md](SPIKE.md). Reaching your sessions from a phone through a service you host yourself (GitHub sign-in, MongoDB, STUN): [docs/RELAY.md](docs/RELAY.md). Agents (Claude Code, any ACP CLI) and the Android emulator are extensions: see [docs/EXTENSIONS.md](docs/EXTENSIONS.md).

## Try it locally

Requirements: [Bun](https://bun.sh), git, and a Claude Code installation that is already signed in on this machine (the ACP adapter reuses your login). Optional: `docker` (Preview tab), the Android SDK with `ANDROID_HOME` set or in its default location (Preview → Android), `gh` (pull requests).

```bash
bun install
bun run start
```

On **first start**, the terminal prints a sign-in link (`http://127.0.0.1:4317/#token=…`): open it once and you are an administrator. Later:

```bash
bun run login-link        # prints the link again as long as the original token has not been rotated
```

First steps in the interface:
On first launch an administrator is guided by a **setup assistant**: pick an agent and test it (installed, starts, speaks ACP, opens a session, optionally answers a short message), create a workspace, then add a repository, either a local folder or a remote URL that Maalem clones for you (`https`, or `ssh` with the daemon user's keys; it never asks for a password). The **Getting started** page (the `?` at the bottom of the activity bar) keeps the checklist and the key ideas at hand. The same steps by hand:

1. **Create a workspace** (welcome screen): it groups the repositories of one project, for example the back end and the front end.
2. **Add one or more committed repositories** to it: "Choose a folder…" browses the folders of the daemon's machine (git repositories are recognised), or type a path.
3. **Create a session** (the `+` of the activity bar: tick the workspace's repositories and write an instruction): the agent works in its own worktree for each repository.
4. Session views: the **Transcript** is the session page; **Review**, read turn by turn: each answer of the agent leaves a card in the Transcript ("Turn 3 · to review"), the Review shows one turn at a time with the agent's first sentence, and "Read, next turn" moves on; when the agent hands back with turns to read, the Review opens by itself on the first one, once you are not writing to the agent, unless the pane shows something else (setting `review.autoOpen`) (review comments, "Send the review to the agent"); and **Preview** (servers, Docker, web, API client, Android emulator). The narrow **activity bar** on the far left switches the side panel (the workspace with its repositories, sessions and files, or the tasks), and holds the extensions' icons (Git graph with diffs and blame, GitHub pull requests, GitLab merge requests); drag to reorder, right-click to hide, `Ctrl/⌘ 1…9` to jump. The session's header names it (click: go to another session or start one), then shows "3 turns to review", which opens the Review on the first of them (when everything is read, the session's +N −M opens what is not on main yet), and a **Preview** menu; both open in a pane at the right of the Transcript, with files as its tabs; the pane can take the whole width, `Esc` gives the Transcript back (files from the trees of the side panel; a changed file opens on its changes). `Ctrl/⌘ B` hides the side panel and brings it back; hidden, the activity bar shows a pastille per session (coloured: blue working, amber waiting on you, green done and not seen, red error) and a `+` for a new session (`⌘N` in the desktop app). `Ctrl/⌘ K` opens a palette to go to any session (what waits on you first) or run an action, `Ctrl/⌘ P` finds a file of the open session, and `⌃Tab` goes back to the previous session in the desktop app.
**Recover your sessions** (offered by the setup assistant; later, the clock icon at the bottom of the activity bar; admins): the conversations your agent kept on this machine, by project. Maalem keeps a copy of the ones you choose, which stays when the agent deletes its own, and starts nothing. A recovered session is in the side panel, to read; **Resume here** goes on with it in a new worktree, on its branch, with its uncommitted files if you want them. The original is never touched, and *Put back* returns it to the agent. Any agent whose extension reads its history can take part; Claude Code is the only one so far. Sessions started in claude.ai's cloud are not stored on the machine and do not appear.

5. **Tasks** (per workspace): group several sessions and repositories, validate their shared contract, then **Delivery** (commit, push, PR, merge).
   **Messages between sessions**: agents write to each other (tools `peers` and `send_message`). You read what they say in the **Messages** thread (its icon in the activity bar), not in the Transcripts, which only show a line with a link. The workspace setting *Messages between sessions* decides: *Ask me* (default, every message waits for your approval, which you can edit), *Linked sessions* (delivered at once between sessions you linked), or *Automatic*. Even then, more than 10 exchanges in a row between agents without you, or more than 3 messages from one session in one turn, wait for you.
6. **Accounts**: only administrators create workspaces and add repositories to them. The page to invite someone is removed for now; the daemon keeps the accounts.

A workspace belongs to the window, as in VS Code. "Workspace", at the top of the activity bar, opens its page: its repositories (with a read-only browser of their own folders), and what holds for every session there, one section per subject (session start, recipes, messages between sessions, approval rules, checks, budgets, security, Preview tabs, team); its name, at the top, is a menu that switches it or opens it in a new window. Files belong to a session: the "Files" button of the session header opens that session's worktree beside the Transcript, changes coloured. The sessions themselves are the pastilles of the activity bar, the session title's menu and ⌘K.

Data: `~/.maalem/` (SQLite, owner token, worktrees of multi-repo sessions). Another folder: `MAALEM_DATA=/path bun run start`. Another port: `PORT=4400`.
For a throwaway try-out: `MAALEM_DATA=$(mktemp -d) bun run start`.

## Desktop app (Electron)

```bash
bun run desktop                              # window on the local daemon (started or reused), already signed in
MAALEM_URL=https://host:4317 bun run desktop # window on a remote daemon (sign in with your token)
MAALEM_DEBUG_PORT=9333 bun run desktop       # Chromium debugging on 127.0.0.1:9333 (DevTools, scripts)
```

The window is a thin shell: no Node API in the page, no preload script, navigation limited to the daemon's origin (links open in the system browser). The owner token becomes an HttpOnly cookie and never appears in a URL.
Use View → Toggle Developer Tools to debug the interface. On close, the daemon is stopped only if the window started it.

Installers (macOS, signed and notarized; Linux; Windows, not signed) are built by the *Release* workflow when a `v*` tag is pushed, and the app checks GitHub for newer releases: see [docs/RELEASING.md](docs/RELEASING.md).

Settings (user, workspace, application) are in the gear at the bottom of the left bar, or `Ctrl/⌘ ,`.

## Check your changes

```bash
bun run typecheck
(cd packages/daemon && bun test)
(cd packages/ui && bunx vitest run)
bun run e2e:auth && bun run e2e:preview     # no agent needed
bun run e2e:review /path/to/a/repo          # with real agents (so are the other e2e:* scripts)
```

Warning: an agent is not confined to its worktree and inherits your Claude configuration (connectors, allowed Bash). See SPIKE.md, section "Accounts".

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) and [SECURITY.md](SECURITY.md). Licensed under the [MIT license](LICENSE).

Maalem is an independent project. It is not affiliated with, sponsored or endorsed by Anthropic; "Claude" and its symbol are Anthropic trademarks (see `packages/ui/public/agents/README.md`).
