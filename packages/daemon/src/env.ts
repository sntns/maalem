/**
 * The environment given to what runs on behalf of a session (agents, checks, agent login): the daemon's, without the
 * daemon's own credentials. An agent must not push or open pull requests with the machine's forge tokens: that is delivery,
 * which a person does.
 */
export const stripEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([k]) => !/^(MAALEM_|GITLAB_TOKEN$|GITHUB_TOKEN$|GH_TOKEN$)/.test(k)));
