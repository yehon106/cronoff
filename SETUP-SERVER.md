# Code server for Java, C#, Go, Rust and Kotlin (optional)

These five languages cannot run inside the browser. The website sends them to `api/run.js` on Vercel, which forwards them to a code runner **that you provide**. Every other language works without this. Your own PC and the desktop app do not need it either (`SETUP-LOCAL-PC.md`).

## Set it up

1. Get a runner: a [Piston](https://github.com/engineer-man/piston) or [Judge0](https://judge0.com) instance that you host or subscribe to. Only use a sandboxed runner.
2. Vercel, your project, **Settings**, **Environment Variables**: add `RUNNER_URL` (and the optional ones below).
3. **Deployments**, **Redeploy**.
4. Open `https://YOUR-SITE/api/run`. You should see `{"ready":true}`.

| Variable | Needed | What it is |
| --- | --- | --- |
| `RUNNER_URL` | yes | Base address of the runner |
| `RUNNER_TYPE` | no | `piston` (default) or `judge0` |
| `RUNNER_KEY` | no | Sent as `Authorization` (Piston) or `X-Auth-Token` (Judge0) |
| `RUNNER_HEADERS` | no | Extra headers as JSON |
| `ACCESS_CODE` | recommended | The site asks for this code before running server languages |
| `JUDGE0_IDS` | no | JSON that overrides Judge0 language ids, for example `{"java":62}` |
| `RUN_PER_MINUTE` | no | Runs per minute for all visitors together (default 60) |
| `RUN_PER_DAY` | no | Runs per day for all visitors together (default 2000) |

## Limits

- Code up to 64 KiB, input up to 16 KiB, output up to 64 KiB, 12 runs per minute per visitor.
- The limits hold across all server instances only when the accounts database is connected (`SETUP-ACCOUNTS.md`). Without it, each instance counts on its own.
