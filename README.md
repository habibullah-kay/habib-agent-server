# habib-agent-server

Cloudflare Worker that the Habib Agent Android app talks to: chat over four
providers, memory, skills, scheduled jobs, and a light code check. State lives
in one KV namespace (`AGENT_KV`).

```
src/
  worker.js            fetch + scheduled entry, routing
  lib/
    auth.js            fail-closed Bearer check, JSON + CORS helpers
    store.js           KV records (memory:, skill:, job:, result:, usage:)
    seedSkills.js      built-in skills, seeded once via POST /seed
    providers.js       Gemini / OpenRouter / Cerebras / Groq
    memorySkills.js    memory + skill CRUD
    chat.js            /chat, system-prompt building, usage counter
    check.js           /check (syntax + balance checks only)
    jobs.js            /jobs, cron runner
```

`worker-single.js` was the old single-file build; `src/` is the same code with
one module per section. `wrangler.toml` points at `src/worker.js`.

## Setup

Live deployment: **https://habib-agent.habibit.workers.dev** — check it with
`curl -s https://habib-agent.habibit.workers.dev/health`. The account subdomain
is `habibit`; `habib-agent` on its own is not a hostname (browsers report
`DNS_PROBE_FINISHED_NXDOMAIN`).

```sh
npx wrangler kv namespace create AGENT_KV     # paste the id into wrangler.toml
npx wrangler secret put AGENT_SECRET          # required, otherwise every call is 401
npx wrangler secret put GEMINI_API_KEY        # needed for scheduled jobs
npx wrangler secret put GROQ_API_KEY          # optional
npx wrangler deploy
curl -X POST -H "authorization: Bearer $SECRET" https://<worker>/seed
```

## API

| Method | Path | What |
|---|---|---|
| GET | `/` `/health` | `{ok, kv, secretSet}` — no auth, never echoes the secret |
| POST | `/chat` | `{message, provider?, model?, apiKey?, image?, remember?}` → `{text, skillCount, memoryCount}` |
| POST | `/check` | `{code, language}` → `{problems, lines}` |
| POST | `/seed` | idempotent built-in skills |
| GET/POST | `/memory` `/skill` | list (`?q=`) / create |
| DELETE | `/memory/:id` `/skill/:id` | delete one |
| GET/POST | `/jobs`, POST `/job/:id/run`, DELETE `/job/:id` | scheduled jobs |
| cron | `*/5 * * * *` | runs due jobs |

Auth: `authorization: Bearer <AGENT_SECRET>` on every path except `/` and
`/health`. API keys are never stored — the app may send one per request, or the
worker uses the secret set on the deployment.

## Tests

```sh
node test/worker.test.mjs
```

17 assertions over a fake KV and a stubbed `fetch`: auth (including fail-closed
when `AGENT_SECRET` is missing), routing, seed idempotency, memory CRUD/search,
skill + memory injection into the system prompt, `remember`, image validation,
per-request API keys not being persisted, provider errors, and the URL each
provider is called on.