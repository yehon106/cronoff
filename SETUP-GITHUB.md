# GitHub: Gist and repository push (Phase 9)

Cronoff can push your tabs to a GitHub Gist or commit them to a repository, and open any Gist as tabs.
Everything needs the internet. Nothing is queued for later. Loading a public or secret Gist needs no account.

## Two ways to connect (Settings > GitHub > Connect GitHub)

1. **A personal access token (works everywhere, nothing to set up).** On GitHub make a token with the `gist` and `public_repo` scopes and a short expiry (for a private repository use a fine-grained token limited to it; the `repo` scope opens all of them), paste it, press Connect. It is saved as plain text in this browser's IndexedDB only. Disconnect deletes it.
2. **Sign in with GitHub (website only, needs a GitHub OAuth app).** The client secret stays on the server.
   1. GitHub > Settings > Developer settings > OAuth Apps > New OAuth App.
   2. Authorization callback URL: `https://YOUR-SITE/api/github` (for example `https://cronoff.vercel.app/api/github`).
   3. In Vercel > Project > Settings > Environment Variables add `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `SESSION_SECRET` (random text, 16 characters minimum, 32 or more is better; the accounts feature uses the same one). No database is needed. Optional: `GITHUB_REDIRECT_URI` to force the callback address.
   4. Redeploy. The button "Sign in with GitHub" turns on by itself.

The token is never logged, never put in a URL, and only goes to api.github.com. After the sign in, `/api/github` parks it for two minutes in an encrypted HttpOnly cookie, the page claims it once and keeps it in IndexedDB.

## What the commands do (Ctrl+K: Connect GitHub, Push to Gist, Push to Repo, Load Gist)

- **Push to Gist**: this tab or all tabs; new secret or public gist, or update the gist linked to this project (the id is remembered). Other files already in the gist are left alone. Empty tabs are skipped.
- **Push to Repo**: pick a repository and branch (a new branch is made from the default branch), a folder and a commit message. Each file is one commit through the contents API, using the sha GitHub gave. A file that already exists on GitHub with other content, and that you did not push from here before, is not touched until you tick the box. A conflict stops the push. Nothing is ever force-pushed. The pull request box works on a branch other than the default.
- **Load Gist**: paste a gist URL or ID; the files open as tabs.

## Test

`node tests/api-audit3.mjs` checks the server routes, including `api/github.js`, without a network or a GitHub account. CI (`.github/workflows/test.yml`) runs it with the other tests.
