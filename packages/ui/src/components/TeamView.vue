<script setup lang="ts">
import { Check, Copy, KeyRound, ShieldCheck, UserMinus, UserPlus } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import PageShell from "./PageShell.vue";
import SelectMenu from "./SelectMenu.vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatTag } from "@/i18n";
import { auditSentence } from "@/lib/auditsentence";
import { teamActivity } from "@/lib/teamactivity";
import { cn } from "@/lib/utils";
import { useMaalem } from "@/stores/maalem";

/** The people of this daemon: inviting them, what each role may do, and what each one did lately in this workspace. */
const store = useMaalem();
const { t } = useI18n();
const name = ref("");
const email = ref("");
const role = ref("member");
const copied = ref("");
const person = ref("");
const active = computed(() => store.users.filter((u) => !u.revoked));
const former = computed(() => store.users.filter((u) => u.revoked));
const roles = computed(() => [{ value: "member", label: t("team.member") }, { value: "admin", label: t("team.admin") }]);
/** A sign-in link names the address of the page: behind the hosted service that is the service, which does not take these tokens. */
const loginLink = computed(() => (store.issued && !store.relay ? `${location.origin}/#token=${store.issued.token}` : ""));
const activity = computed(() => teamActivity(store.wsSessions, store.events, (id) => store.userName(id), person.value || undefined));
const people = computed(() => [{ value: "", label: t("team.everyone") }, ...store.users.map((u) => ({ value: u.id, label: u.name }))]);

function create() {
  if (!name.value.trim()) return;
  store.teamAction({ t: "user_create", name: name.value.trim(), ...(email.value.trim() ? { email: email.value.trim() } : {}), role: role.value === "admin" ? "admin" : "member" });
  name.value = email.value = "";
}
async function copy(what: string, text: string) {
  await navigator.clipboard?.writeText(text).catch(() => {});
  copied.value = what;
  setTimeout(() => (copied.value = ""), 1500);
}
function revoke(id: string, n: string) {
  if (confirm(t("team.confirmRevoke", { name: n }))) store.teamAction({ t: "user_revoke", id });
}
const at = (ts?: number) => (ts ? new Date(ts).toLocaleString(formatTag.value, { dateStyle: "short", timeStyle: "short" }) : t("team.never"));
function open(sessionId: string) {
  store.select(sessionId);
  store.view = { kind: "session" };
}
</script>

<template>
  <PageShell :title="t('team.title')">
    <p class="text-sm text-muted-foreground"><i18n-t keypath="team.intro" scope="global"><template #gh><code>gh</code></template></i18n-t></p>

    <div v-if="store.issued" class="flex flex-col gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm">
      <p class="font-medium">{{ t("team.issued", { name: store.issued.name }) }}</p>
      <code class="break-all rounded bg-background/60 p-2 text-xs">{{ store.issued.token }}</code>
      <div class="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" @click="copy('token', store.issued.token)"><component :is="copied === 'token' ? Check : Copy" class="size-3.5" /> {{ t("team.copyToken") }}</Button>
        <Button v-if="loginLink" size="sm" variant="outline" @click="copy('link', loginLink)"><component :is="copied === 'link' ? Check : Copy" class="size-3.5" /> {{ t("team.copyLink") }}</Button>
        <Button size="sm" variant="ghost" class="ml-auto" @click="store.dismissIssued()">{{ t("team.noted") }}</Button>
      </div>
      <p class="text-xs text-muted-foreground">{{ loginLink ? t("team.linkWarning") : t("team.directOnly") }}</p>
    </div>

    <form v-if="store.isAdmin" class="flex flex-wrap items-end gap-2 rounded-lg border p-3" @submit.prevent="create">
      <div class="flex min-w-40 flex-1 flex-col gap-1"><label class="text-xs text-muted-foreground">{{ t("team.name") }}</label><Input v-model="name" class="h-8 text-sm" :placeholder="t('team.namePlaceholder')" /></div>
      <div class="flex min-w-40 flex-1 flex-col gap-1"><label class="text-xs text-muted-foreground">{{ t("team.email") }}</label><Input v-model="email" class="h-8 text-sm" type="email" :placeholder="t('team.emailPlaceholder')" /></div>
      <SelectMenu v-model="role" :options="roles" :label="t('team.role')" class="w-28" />
      <Button type="submit" size="sm" :disabled="!name.trim()"><UserPlus class="size-4" /> {{ t("team.invite") }}</Button>
    </form>
    <p v-else class="rounded border border-dashed p-3 text-xs text-muted-foreground">{{ t("team.adminsOnly") }}</p>

    <dl class="grid gap-x-3 gap-y-1 rounded-lg border p-3 text-xs sm:grid-cols-[auto_1fr]">
      <dt class="font-medium">{{ t("team.member") }}</dt>
      <dd class="text-muted-foreground">{{ t("team.memberCan") }}</dd>
      <dt class="font-medium">{{ t("team.admin") }}</dt>
      <dd class="text-muted-foreground">{{ t("team.adminCan") }}</dd>
    </dl>

    <ul class="flex flex-col gap-2">
      <li v-for="u in active" :key="u.id" class="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
        <span :class="cn('size-2 rounded-full', u.online ? 'bg-emerald-500' : 'bg-muted-foreground/40')" :title="u.online ? t('team.online') : t('team.offline')" />
        <span class="font-medium">{{ u.name }}</span>
        <Badge v-if="u.id === store.me?.id" variant="secondary" class="text-[0.625rem]">{{ t("team.you") }}</Badge>
        <Badge :variant="u.role === 'admin' ? 'default' : 'outline'" class="text-[0.625rem]"><ShieldCheck v-if="u.role === 'admin'" class="mr-0.5 size-3" />{{ u.role === "admin" ? t("team.admin") : t("team.member") }}</Badge>
        <span class="text-xs text-muted-foreground">{{ t("team.seen", { email: u.email ?? t("team.noEmail"), when: at(u.lastSeen) }) }}</span>
        <span class="ml-auto flex flex-wrap justify-end gap-1">
          <Button v-if="store.isAdmin || u.id === store.me?.id" size="sm" variant="ghost" :title="t('team.newTokenTitle')" @click="store.teamAction({ t: 'user_rotate', id: u.id })"><KeyRound class="size-3.5" /> {{ t("team.newToken") }}</Button>
          <Button v-if="store.isAdmin && u.id !== store.me?.id" size="sm" variant="ghost" @click="store.teamAction({ t: 'user_update', id: u.id, role: u.role === 'admin' ? 'member' : 'admin' })">{{ u.role === "admin" ? t("team.makeMember") : t("team.makeAdmin") }}</Button>
          <Button v-if="store.isAdmin" size="sm" variant="ghost" class="text-red-400" @click="revoke(u.id, u.name)"><UserMinus class="size-3.5" /> {{ t("team.revoke") }}</Button>
        </span>
      </li>
    </ul>
    <div v-if="former.length" class="text-xs text-muted-foreground">{{ t("team.former", { names: former.map((u) => u.name).join(", ") }) }}</div>

    <section class="flex flex-col gap-2">
      <div class="flex flex-wrap items-center gap-2">
        <h3 class="text-sm font-medium">{{ t("team.activity") }}</h3>
        <SelectMenu v-model="person" :options="people" :label="t('team.who')" class="ml-auto w-44" />
      </div>
      <p v-if="!activity.length" class="rounded border border-dashed p-3 text-xs text-muted-foreground">{{ t("team.noActivity") }}</p>
      <ol v-else class="divide-y rounded-lg border">
        <li v-for="e in activity" :key="`${e.sessionId}/${e.seq}`">
          <button type="button" class="flex w-full flex-col px-3 py-1.5 text-left text-[0.8125rem] hover:bg-accent/50" @click="open(e.sessionId)">
            <span>{{ auditSentence(e) }}</span>
            <span class="truncate text-[0.6875rem] text-muted-foreground">{{ e.session }} · {{ at(e.ts) }}</span>
          </button>
        </li>
      </ol>
    </section>
  </PageShell>
</template>
