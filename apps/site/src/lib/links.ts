export const REPO_URL = "https://github.com/prashantrajm/Leadly";

export const repoFile = (path: string) => `${REPO_URL}/blob/main/${path}`;

export const GUIDE_URL = repoFile("docs/self-hosting.md");
