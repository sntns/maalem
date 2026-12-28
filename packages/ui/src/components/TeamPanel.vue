<script setup lang="ts">
import { Check, Copy, KeyRound, UserMinus } from "@lucide/vue";
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import PageField from "./PageField.vue";
import PageForm from "./PageForm.vue";
import PageRow from "./PageRow.vue";
import PageSection from "./PageSection.vue";
import SelectMenu from "./SelectMenu.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatTag } from "@/i18n";
import { auditSentence } from "@/lib/auditsentence";
import type { MenuItem } from "@/lib/contextmenu";
import { teamActivity } from "@/lib/teamactivity";
import { useMaalem } from "@/stores/maalem";

/** The people of this daemon: who they are, their role, inviting them, and what each one did lately in this workspace. */
const store = useMaalem();
const { t } = useI18n();
const inviting = ref(false);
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

/** What was done lately: a dozen lines, the rest when asked. */
const FEW = 12;
const all = ref(false);
const activity = computed(() => teamActivity(store.wsSessions, store.events, (id) => store.userName(id), person.value || undefined));
const shown = computed(() => (all.value ? activity.value : activity.value.slice(0, FEW)));
const people = computed(() => [{ value: "", label: t("team.everyone") }, ...store.users.map((u) => ({ value: u.id, label: u.name }))]);

function create() {
  store.teamAction({ t: "user_create", name: name.value.trim(), ...(email.value.trim() ? { email: email.value.trim() } : {}), role: role.value === "admin" ? "admin" : "member" });
  name.value = email.value = "";
  role.value = "member";
  inviting.value = false;
}
async function copy(what: string, text: string) {
  await navigator.clipboard?.writeText(text).catch(() => {});
  copied.value = what;
  setTimeout(() => (copied.value = ""), 1500);
}
function menuOf(u: (typeof store.users)[number]): (MenuItem | false)[] {
  return [
    (store.isAdmin || u.id === store.me?.id) && { label: t("team.newToken"), hint: t("team.newTokenHint"), icon: KeyRound, action: () => store.teamAction({ t: "user_rotate", id: u.id }) },
    { separator: true },
    store.isAdmin && { label: t("team.revoke"), icon: UserMinus, danger: true, action: () => void (confirm(t("team.confirmRevoke", { name: u.name })) && store.teamAction({ t: "user_revoke", id: u.id })) },
  ];
}
const seen = (u: (typeof store.users)[number]) => (u.online ? t("team.online") : u.lastSeen ? t("team.seen", { when: at(u.lastSeen) }) : t("team.never"));
/** The hour today, the day before that. */
const at = (ts: number) => {
  const d = new Date(ts);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(formatTag.value, { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString(formatTag.value, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
function open(sessionId: string) {
  store.select(sessionId);
  store.view = { kind: "session" };
}
</script>

<template>
  <!-- a token is shown once: what to do with it comes before anything else -->
  <div v-if="store.issued" class="mt-6 flex flex-col gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-[0.84375rem]" role="status">
    <p class="font-medium">{{ t("team.issued", { name: store.issued.name }) }}</p>
    <code class="break-all rounded-lg border bg-background px-2.5 py-2 text-xs">{{ store.issued.token }}</code>
    <p class="text-[0.78125rem] text-muted-foreground">{{ loginLink ? t("team.linkWarning") : t("team.directOnly") }}</p>
    <div class="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" @click="copy('token', store.issued.token)"><component :is="copied === 'token' ? Check : Copy" class="size-3.5" /> {{ t("team.copyToken") }}</Button>
      <Button v-if="loginLink" size="sm" variant="outline" @click="copy('link', loginLink)"><component :is="copied === 'link' ? Check : Copy" class="size-3.5" /> {{ t("team.copyLink") }}</Button>
      <Button size="sm" class="ml-auto" @click="store.dismissIssued()">{{ t("team.noted") }}</Button>
    </div>
  </div>

  <PageSection :title="t('team.members')" :hint="store.isAdmin ? t('team.hint') : t('team.adminsOnly')" :details="t('team.intro')">
    <template #details>
      {{ t("team.intro") }}
      <span v-for="r in (['member', 'admin'] as const)" :key="r" class="mt-1 block"><span class="font-medium text-foreground">{{ t(`team.${r}`) }}</span>{{ t("page.colon") }} {{ t(`team.${r}Can`) }}</span>
    </template>
    <template v-if="store.isAdmin" #action><Button size="sm" variant="outline" :aria-expanded="inviting" @click="inviting = !inviting">{{ t("team.invite") }}</Button></template>
    <template v-if="inviting" #form>
      <PageForm :submit="t('team.inviteGo')" :disabled="!name.trim()" @submit="create" @cancel="inviting = false">
        <PageField :label="t('team.name')"><Input v-model="name" class="bg-background text-[0.8125rem] dark:bg-background" :placeholder="t('team.namePlaceholder')" /></PageField>
        <PageField :label="t('team.email')"><Input v-model="email" class="bg-background text-[0.8125rem] dark:bg-background" type="email" :placeholder="t('team.emailPlaceholder')" /></PageField>
        <PageField :label="t('team.role')" wide :hint="t(role === 'admin' ? 'team.adminCan' : 'team.memberCan')"><SelectMenu v-model="role" :options="roles" :label="t('team.role')" class="w-48 rounded-lg text-[0.8125rem] max-md:w-full" /></PageField>
      </PageForm>
    </template>
    <PageRow v-for="u in active" :key="u.id" field :hint="[u.email ?? t('team.noEmail'), seen(u)].join(' · ')" :menu="store.isAdmin || u.id === store.me?.id ? menuOf(u) : undefined">
      <template #lead>
        <span class="relative -mr-2 grid size-7.5 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold" aria-hidden="true">{{ u.name.charAt(0).toUpperCase() }}<span v-if="u.online" class="absolute -bottom-px -right-px size-2.5 rounded-full border-2 border-card bg-emerald-500" /></span>
      </template>
      <template #label><span class="truncate">{{ u.name }}</span><span v-if="u.id === store.me?.id" class="text-muted-foreground">{{ t("team.you") }}</span></template>
      <!-- nobody changes their own role: the daemon refuses it too -->
      <SelectMenu v-if="store.isAdmin && u.id !== store.me?.id" class="w-full rounded-lg text-[0.8125rem]" :label="t('team.role')" :model-value="u.role" :options="roles" @update:model-value="store.teamAction({ t: 'user_update', id: u.id, role: $event === 'admin' ? 'admin' : 'member' })" />
      <span v-else class="w-full pl-2.5 text-left text-[0.8125rem] text-muted-foreground" :title="u.id === store.me?.id ? t('team.ownRole') : undefined">{{ t(u.role === "admin" ? "team.admin" : "team.member") }}</span>
    </PageRow>
  </PageSection>
  <p v-if="former.length" class="mt-1.5 text-[0.78125rem] text-muted-foreground">{{ t("team.former", { names: former.map((u) => u.name).join(", ") }) }}</p>

  <PageSection :title="t('team.activity')" :empty="activity.length ? undefined : t('team.noActivity')">
    <template #action><SelectMenu v-model="person" :options="people" :label="t('team.who')" class="w-36 rounded-lg text-[0.8125rem]" /></template>
    <button v-for="e in shown" :key="`${e.sessionId}/${e.seq}`" type="button" class="flex min-h-10 w-full items-center gap-4 px-4 py-1.5 text-left text-[0.8125rem] first:rounded-t-xl last:rounded-b-xl hover:bg-accent/50" @click="open(e.sessionId)">
      <span class="min-w-0 flex-1 truncate">{{ auditSentence(e) }}<span class="text-muted-foreground"> · {{ e.session }}</span></span>
      <time class="shrink-0 text-xs tabular-nums text-muted-foreground" :datetime="new Date(e.ts).toISOString()">{{ at(e.ts) }}</time>
    </button>
    <button v-if="activity.length > shown.length" type="button" class="flex min-h-10 w-full items-center rounded-b-xl px-4 text-left text-[0.8125rem] text-muted-foreground hover:bg-accent/50 hover:text-foreground" @click="all = true">{{ t("team.showAll", { count: activity.length }) }}</button>
  </PageSection>
</template>
