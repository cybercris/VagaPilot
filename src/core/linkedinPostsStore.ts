/**
 * Disk store for triaged LinkedIn posts (`data/linkedin-posts.json`, git-ignored).
 * Server/CLI only: uses node:fs. Never import from React components.
 */
import fs from 'node:fs';
import path from 'node:path';
import { LINKEDIN_POSTS_STORE_VERSION, type LinkedInPostsStore } from './linkedinPostTriage';

const DEFAULT_FILE = path.resolve(process.cwd(), 'data', 'linkedin-posts.json');

export function createEmptyLinkedInPostsStore(): LinkedInPostsStore {
  return { version: LINKEDIN_POSTS_STORE_VERSION, updatedAt: null, lastSource: null, items: [], dismissedIds: [] };
}

export function loadLinkedInPostsStore(file = DEFAULT_FILE): LinkedInPostsStore {
  try {
    if (!fs.existsSync(file)) return createEmptyLinkedInPostsStore();
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<LinkedInPostsStore>;
    return {
      ...createEmptyLinkedInPostsStore(),
      ...parsed,
      items: Array.isArray(parsed.items) ? parsed.items : [],
      dismissedIds: Array.isArray(parsed.dismissedIds) ? parsed.dismissedIds : [],
    };
  } catch {
    return createEmptyLinkedInPostsStore();
  }
}

export function saveLinkedInPostsStore(store: LinkedInPostsStore, file = DEFAULT_FILE): LinkedInPostsStore {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, file);
  return store;
}
