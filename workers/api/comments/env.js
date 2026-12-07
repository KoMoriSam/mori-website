import { configuredDiscussionScopes, testDiscussionRepository } from "../../../shared/discussions.js";
import { discussionGithub } from "./installation.js";

let metadata;

async function resolveTestDiscussions(env, repository, createClient) {
  const github = await createClient(env, repository);
  const [owner, name] = repository.split("/");
  const { repository: repo } = await github.graphql(`
    query($owner: String!, $name: String!) {
      repository(owner: $owner, name: $name) {
        id nameWithOwner isPrivate hasDiscussionsEnabled
        discussionCategories(first: 30) { nodes { id name } }
      }
    }
  `, { owner, name });
  if (!repo?.isPrivate || !repo.hasDiscussionsEnabled ||
      repo.nameWithOwner.toLowerCase() !== repository.toLowerCase())
    throw new Error("The test discussion repository must be private with Discussions enabled");
  const categories = repo.discussionCategories.nodes;
  const general = categories.find(({ name }) => name === "General") || categories[0];
  const paragraph = categories.find(({ name }) => name === "Ideas") || general;
  const source = { name: repo.nameWithOwner, id: repo.id };
  const scopes = {
    article: { repo: source, category: general },
    book: { repo: source, category: general },
    chapter: { repo: source, category: general },
    "article-paragraph": { repo: source, category: paragraph },
    "novel-paragraph": { repo: source, category: paragraph },
  };
  const settings = JSON.stringify(scopes);
  configuredDiscussionScopes({ ...env, MORI_TEST_DISCUSSIONS: settings });
  return settings;
}

export async function discussionEnvironment(env, { createClient = discussionGithub } = {}) {
  if (env?.MORI_ENV !== "test" || env.MORI_TEST_DISCUSSIONS) return env;
  const repository = testDiscussionRepository(env);
  if (createClient !== discussionGithub) {
    return { ...env, MORI_TEST_DISCUSSIONS: await resolveTestDiscussions(env, repository, createClient) };
  }
  const key = JSON.stringify([env.GITHUB_APP_ID, env.GITHUB_INSTALLATION_ID, repository]);
  if (metadata?.key !== key || metadata.until <= Date.now()) {
    const pending = resolveTestDiscussions(env, repository, createClient).catch((error) => {
      if (metadata?.pending === pending) metadata = undefined;
      throw error;
    });
    metadata = { key, pending, until: Date.now() + 300_000 };
  }
  return { ...env, MORI_TEST_DISCUSSIONS: await metadata.pending };
}
