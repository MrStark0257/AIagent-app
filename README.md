# AI Agent Sales Office

A React + Vite dashboard of cartoon "AI agents" that find local businesses, audit their websites, draft outreach, and track a sales pipeline.

## Setup

```bash
npm install
cp .env.example .env   # add DEEPSEEK_API_KEY and/or GEMINI_API_KEY
```

## Run

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server with hot reload at http://localhost:8080 (includes the `/api` routes) |
| `npm run build` | Typecheck and build to `dist/` |
| `npm start` | Production server: serves `dist/` plus `/api` at http://127.0.0.1:8080 |

## How it works

All calls that need a key or a server live in [server/api.mjs](server/api.mjs), which both the dev server and `npm start` use:

- `POST /api/ai`: sends prompts to DeepSeek, then to Gemini as fallback. Keys are read from `.env` on the server and never sent to the browser. A user can also paste their own key in the Outreach tab; it is stored in that browser and forwarded only to its provider.
- `GET /api/audit?url=`: fetches a public page and scores SEO, mobile, security and CTA basics. Private and internal addresses are blocked.
- `GET /api/places?q=`: looks up real businesses on OpenStreetMap (Nominatim), with a 10-minute cache.
- `GET /api/status`: shows which AI provider is configured.
- `/api/leads` (`GET`, `POST`, `PATCH /:id`, `DELETE /:id`): the team's shared lead list, saved in `data/leads.json`, which git ignores. Set `DATA_DIR` to store it somewhere else. Lead Hunter, Outreach, the Sequencer and the CRM all read this one list. A lead is in the CRM when `inPipeline` is true.

## Data honesty

- Leads are tagged by source: **OpenStreetMap** (a real listing), **AI suggestion** (unverified, the business may not exist), or **Sample** (built-in demo data).
- Audit scores come from heuristics measured from the server. The revenue-loss figure is a rough heuristic, not based on traffic data. Before a live audit runs, the audit screen shows a **SAMPLE** placeholder, and sample numbers are never passed to outreach.
- Outreach templates quote only real audit results. Without a real audit, they quote no numbers at all.

## Deploying

Run `npm run build && npm start` on a host with Node 21.7+. By default it listens on `127.0.0.1`. Set `HOST=0.0.0.0` to expose it, and put it behind authentication first, because `/api/ai` spends your AI credits for anyone who can reach it.
