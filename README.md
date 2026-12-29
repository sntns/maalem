<p align="center"><img src="assets/logo/maalem.svg" alt="Maalem" width="96" height="96"></p>

# Maalem

**English** · [Français](README.fr.md)

> **Maalem** is an open-source IDE for teams where you *supervise coding agents instead of coding*: one git worktree per session, live diff review, multi-repo workspaces, approvals, and coordination between sessions, built on the [Agent Client Protocol](https://agentclientprotocol.com) (ACP).
> It runs as a Bun daemon (SQLite) with a Vue web UI and an optional Electron shell.
> Status: early, pre-1.0.

Supervise coding agents (ACP) instead of coding: a session = a git worktree, diff review, coordination between sessions, delivery per task.
Architecture, security and limits: [SPIKE.md](SPIKE.md). Reaching your sessions from a phone through a service you host yourself (GitHub sign-in, MongoDB, STUN): [docs/RELAY.md](docs/RELAY.md). Agents (Claude Code, any ACP CLI) and the Android emulator are extensions: see [docs/EXTENSIONS.md](docs/EXTENSIONS.md).

## Try it locally

Requirements: [Bun](https://bun.sh), git, and a Claude Code installation that is already signed in on this machine (the ACP adapter reuses your login). Optional: `docker` (Services tab), the Android SDK with `ANDROID_HOME` set or in its default location (Android tab), `gh` (pull requests).

```bash
bun install
bun run start
```

On **first start**, the terminal prints a sign-in link (`http://127.0.0.1:4317/#token=…`): open it once and you are an administrator. Later:

```bash
bun run login-link        # prints the link again as long as the original token has not been rotated
```

First steps in the interface:
On first launch an administrator is guided by a **setup assistant**: say what to call you (name and email, suggested from the agent's account when it has one; you can change them later in the account menu), pick an agent and test it (installed, starts, speaks ACP, opens a session, optionally answers a short message), create a workspace, then add a repository, either a local folder or a remote URL that Maalem clones for you (`https`, or `ssh` with the daemon user's keys; it never asks for a password). The **Getting started** page (in the account menu, bottom left) keeps the checklist and the key ideas at hand. The same steps by hand:

1. **Create a workspace** (welcome screen): it groups the repositories of one project, for example the back end and the front end.
2. **Add one or more committed repositories** to it: "Choose a folder…" browses the folders of the daemon's machine (git repositories are recognised), or type a path.
3. **Create a session** (*New session*, in the left column: tick the workspace's repositories and write an instruction): the agent works in its own worktree for each repository.
4. Session views: the **Transcript** is the session page, and one row of tabs under the session's title holds what serves to check its result: **Code**, **Files**, **Checks** (the workspace's commands, failed or passed), **Pull request** (its CI live: jobs, steps, the log of what failed, sent to the agent or run again; then commit, push, pull request or local merge, per repository), then "More" with the views of the running result: Web, API client, Services (servers, Docker), Android, QEMU, Terminal, Documents. The row does not change with what runs: an administrator chooses on the Workspace page which of these views stay in it, and an agent can add one for its session. **Code** is read turn by turn: each answer of the agent leaves a card in the Transcript ("Turn 3 · to review"), Code shows one turn at a time with the agent's first sentence, and "Read, next turn" moves on (review comments, "Send the review to the agent"); when the agent hands back with turns to read, it opens by itself on the first one, once you are not writing to the agent, unless the pane shows something else (setting `review.autoOpen`). The **left column** has the workspace's name (its menu holds the workspace settings) with the search beside it, the **Overview**, then the sessions with a coloured dot (blue works, amber waits for you, green finished and not seen yet, red error) and a line that says what each is at ("+" starts one, the arrow recovers yours), what waits for you, and your account. The **Overview** is the whole workspace in tabs: *Agents* (what waits for your decision, then what each agent does and what there is to check of it), *CI* (what runs on every GitHub repository of the workspace, failures first), *Repositories* (the code of the repositories' own folders, each with its branch, readable without any session), the Git graph, pull requests and merge requests, *Messages*, and *Tasks* once there is one (drag to reorder, right-click to hide, `Ctrl/⌘ 1…9` to jump). `Ctrl/⌘ B` hides it and brings it back; `⌘N` starts a session in the desktop app. A click on a tab opens it in a pane at the right of the Transcript, a click on the open one closes it; Code says "3 to review" and opens on the first of them (when everything is read, on what is not on main yet), and the open files are a line of the Files view (a changed file opens on its changes). The pane can take the whole width, `Esc` gives the Transcript back. `Ctrl/⌘ K` opens a palette to go to any session (what waits on you first) or run an action, `Ctrl/⌘ P` finds a file of the open session, and `⌃Tab` goes back to the previous session in the desktop app.
   Maalem follows the CI of the pull requests its sessions open (GitHub): a failure goes back to the agent, at most twice in a row; a pass is merged by itself when the session acts without asking, else you are asked (setting *Pull request follow-up* on the Workspace page).
**Recover your sessions** (offered by the setup assistant; later, the arrow beside *Sessions* in the left column, or the account menu; admins): the conversations your agent kept on this machine, by project. Maalem keeps a copy of the ones you choose, which stays when the agent deletes its own, and starts nothing. A recovered session is on that same page and in ⌘K, to read; **Resume here** goes on with it in a new worktree, on its branch, with its uncommitted files if you want them. The original is never touched, and *Put back* returns it to the agent. Any agent whose extension reads its history can take part; Claude Code is the only one so far. Sessions started in claude.ai's cloud are not stored on the machine and do not appear.

5. **Tasks** (per workspace): group several sessions and repositories, validate their shared contract, then **Delivery** (commit, push, PR, merge).
   **Messages between sessions**: agents write to each other (tools `peers` and `send_message`). You read what they say in the **Messages** thread (a tab of the Overview), not in the Transcripts, which only show a line with a link. The workspace setting *Messages between sessions* decides: *Ask me* (default, every message waits for your approval, which you can edit), *Linked sessions* (delivered at once between sessions you linked), or *Automatic*. Even then, more than 10 exchanges in a row between agents without you, or more than 3 messages from one session in one turn, wait for you.
6. **Accounts**: only administrators create workspaces and add repositories to them. The page to invite someone is removed for now; the daemon keeps the accounts.

A workspace belongs to the window, as in VS Code. Its name, at the top of the left column, is a menu that switches it, says what waits in each, and opens any of them in a window of its own (the button on its line, or ⌘/Ctrl-click); one that already has a window is brought forward. The desktop app reopens its windows where they were, and opens Claude's links (artifacts) in a pane at the right of the same window, with its own sign-in to claude.ai; every other link goes to your browser. *Workspace settings*, in that same menu, opens its page: its repositories (with a read-only browser of their own folders), and what holds for every session there, in four tabs: General (repositories, new sessions, recipes, the views under a session's title), Agent autonomy (messages between sessions, file access, approval rules), Checks and budget, Team. Files belong to a session: its Files tab opens that session's worktree beside the Transcript, changes coloured. The sessions themselves are in the left column (sub-sessions under their parent, a coloured dot, the number of turns to review), in the Overview and in ⌘K.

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

Settings (your preferences, and the whole installation) are in the account menu at the bottom of the left column, or `Ctrl/⌘ ,`.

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
