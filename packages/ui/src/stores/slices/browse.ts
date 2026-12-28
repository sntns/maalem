import { t } from "@/i18n";
import type { ApiResult, ApiSpec, ClientMessage, ServerMessage } from "@maalem/protocol";
import { ref, type Ref } from "vue";
import type { createRpc } from "@/lib/rpc";

export type FileContent = { content: string; truncated: boolean; binary: boolean; mime?: string };

/** What a session produced (previews, containers, API specs) and read-only browsing of files (repositories and session worktrees). */
export function createBrowse(d: { send: (m: ClientMessage) => void; selectedId: Ref<string | null>; rpc: ReturnType<typeof createRpc> }) {
  const { send, selectedId, rpc } = d;
  const previews = ref<Record<string, Extract<ServerMessage, { t: "preview" }>>>({});
  const containerLogs = ref<Record<string, string>>({});
  const apiSpecs = ref<Record<string, { source: string; spec: ApiSpec }>>({});
  // browsing a registered repository (no session needed)
  const dirListing = ref<Extract<ServerMessage, { t: "dir_list" }> | null>(null);
  const repoFiles = ref<Record<string, { files: string[]; changed: Record<string, "A" | "M">; branch?: string }>>({});
  const repoContent = ref<Record<string, FileContent>>({});
  const changedFiles = ref<Record<string, Record<string, "A" | "M">>>({});
  const fileContent = ref<Record<string, FileContent>>({});
  const toolImages = ref<Record<string, { mime: string; data: string }[]>>({});
  const loadToolImages = (sid: string, toolCallId: string) => send({ t: "tool_images", session: sid, toolCallId });
  /** The attachments of the person's prompts, by `<session>\0<id>`: null while asked for, `found: false` when the daemon lost them. */
  const attachmentData = ref<Record<string, { found: boolean; mime?: string; data?: string } | null>>({});
  function loadAttachment(sid: string, id: string) {
    const k = `${sid}\0${id}`;
    if (k in attachmentData.value) return; // asked once
    attachmentData.value[k] = null;
    send({ t: "attachment", session: sid, id });
  }
  /** Pages the sessions published, as fetched, by session and id. */
  const published = ref<Record<string, { type: "html" | "markdown" | "svg"; content: string }>>({});
  const openArtifact = (session: string, id: string) => send({ t: "artifact_open", session, id });
  const fileKey = (sid: string, p: string) => `${sid}\0${p}`;
  const refreshRepo = (id: string) => send({ t: "repo_files", repo: id });
  // file contents are read on demand by the editor tabs that show them
  const loadRepoFile = (id: string, path: string) => send({ t: "repo_file", repo: id, path });
  const repoFile = (id: string, path: string) => repoContent.value[`${id}\0${path}`] ?? null;
  const loadSessionFile = (sid: string, path: string) => send({ t: "file", session: sid, path });
  const sessionFile = (sid: string, path: string) => fileContent.value[fileKey(sid, path)] ?? null;
  const scanPreview = () => selectedId.value && send({ t: "preview_scan", session: selectedId.value });
  const dockerLogs = (container: string) => selectedId.value && send({ t: "docker_logs", session: selectedId.value, container });
  const dockerAction = (container: string, action: "start" | "stop" | "restart") => selectedId.value && send({ t: "docker_action", session: selectedId.value, container, action });
  const loadApi = (source: string) => selectedId.value && send({ t: "api_load", session: selectedId.value, source });
  /** Send one HTTP request through the daemon; resolves with its answer. */
  function apiRequest(call: { method: string; url: string; headers: { name: string; value: string }[]; body?: string }): Promise<{ result?: ApiResult; error?: string }> {
    const session = selectedId.value;
    if (!session) return Promise.resolve({ error: t("store.noSession") });
    const id = rpc.id("q");
    return rpc.expect<{ result?: ApiResult; error?: string }>(id, 30_000, { error: t("store.noAnswer") }, () => send({ t: "api_request", session, id, ...call }));
  }
  return { published, openArtifact, toolImages, loadToolImages, attachmentData, loadAttachment, previews, containerLogs, apiSpecs, dirListing, repoFiles, repoContent, changedFiles, fileContent, fileKey, refreshRepo, loadRepoFile, repoFile, loadSessionFile, sessionFile, scanPreview, dockerLogs, dockerAction, loadApi, apiRequest };
}
