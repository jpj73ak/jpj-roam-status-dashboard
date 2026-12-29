# Status Dashboard

Read-only live status dashboard for a Pi Roam installation (`ops.update-dashboard`), with page tabs: **Top Pick Now**
(which provider/model to use right now for the preferred model DeepSeek V4.1 Flash 1214, and the best next choice for
coding work), **OpenCode Go Usage** with per-model limits, **Synthetic Go Usage** (synthetic.new) with Go plan limits,
**AI Subscription Monitor** (both subscriptions' plans side by side: cost, 7-day value and the next tier to move to),
**Host Stats** (CPU, memory, disk, network graphs, the agents running and the top apps by CPU / memory), the **Update
log** from `/home/pi_agent/pi-update.log`, and the owner-only **Access** panel.

Repository: <https://github.com/jpj73ak/jpj-roam-status-dashboard> — see **[INSTALL.md](INSTALL.md)** for installing it
on a Pi Roam, connecting providers, and recovering it on a new machine.

The `pi-roam status` / version and Tailscale sections were removed: that information lives in Session Info and the
Tailscale Roam panel.

## Page tabs

The dashboard is split into `Tabs` (Elanor/Base UI tabs) and the open tab is part of the address (`/-/go`,
`/-/synthetic`, `/-/monitor`, `/-/host`, `/-/log`, `/-/access`; no segment is Top Pick Now, the start tab), so Back
returns to the tab shown before and a reload lands on it. Viewers who are not owners never see the **Access** tab.

## What it shows

- **`Top Pick Now` tab** — a plain-language answer to "which provider/model should I use right now?":
  - **At a glance (top strip)** — three cards side by side: **In use now** (every model Pi's non-archived
    sessions are set to, grouped by provider and model, with session counts, busy / idle / offline workers from the
    live host agents, the current route status like `PEAK 2×` or `PLAN / WEEK HIGH`, the per-1M rate and
    `TOP PICK` / `SAVE PICK` tags; busy models first, up to six rows), **Top pick now** (the model to use right now —
    the preferred DeepSeek model when usable, the best usable fallback, or the best fit for the selected work
    categories — with its badge, reason, rate, availability, recent use, runway, safety score, `IN USE` tag and the
    id to pick in Pi) and **Top alternative to save** (the best quota-value model among usable candidates with
    coding capability ≥ 70, with its rate next to the top pick's rate).
  - **The answer** — one headline verdict for the preferred model **DeepSeek V4.1 Flash 1214**: `USE DEEPSEEK NOW`
    (on Synthetic Go or OpenCode Go, whichever route has the higher safety score), `PEAK 2× FOR 1h 30m` (usable now but
    at OpenCode Go's 2× peak pricing with a live countdown to flat rate), `WAIT 1h 30m` (both routes blocked, with
    the soonest reset time), or `DEEPSEEK NOT AVAILABLE`. The banner also names the exact model id to pick in Pi
    (e.g. `Synthetic → syn:large:text (or hf:deepseek-ai/DeepSeek-V4.1-Flash-1214)` or
    `OpenCode Go → deepseek-v4.1-flash`). When work categories are selected and another model clearly fits them
    better, the answer adds a **best fit for your work** line and the Top pick now card switches to it.
  - **DeepSeek on your providers + headroom, recent use and runway** — one row per provider (Synthetic Go,
    OpenCode Go) showing:
    - status (`USE NOW`, `PEAK 2×`, `PLAN / WEEK HIGH`, `RATE LIMITED (5-hour)`, `MODEL CAP HIGH`, …) and the per-1M
      token rate (plan rate vs usage-based on Synthetic; base rate with the active peak multiplier on Go);
    - **Available now** — what is left on each provider for the model (Synthetic plan/week % and the model's monthly
      Go allowance %/tokens; OpenCode Go weekly/monthly/5h meters and the model's remaining monthly cap);
    - **Recent use** — local Pi usage on that provider from worker transcripts: the last **7 UTC days** (tokens,
      requests, API value) plus the rolling **last 24 hours**, and per-model 7-day figures (tokens/USD for Synthetic,
      7-day spend and requests for OpenCode Go);
    - **Runway & safety** — how long the quota lasts at the recent pace, projected to a **80% planning ceiling** (so
      you switch before the 90% hard cutoff): Synthetic's weekly pool is projected against its ~14.3%/day
      regeneration (+2% steps over a week), its monthly token allowance against the 7-day/24h token burn; OpenCode Go's
      weekly/monthly/5h meters against their elapsed-window pace and reset times, and the model's monthly cap against
      its 7-day spend. A **safety score 0–100** = 55% headroom to the hard limit + 45% runway (a week of runway scores
      full runway marks; steady/recovering burn counts as full). When both providers are usable for DeepSeek, the
      higher safety score wins (previously Synthetic always won); a near-full model cap on Go (`~% of its $/mo cap
      used in Pi`) or a near-full Synthetic Go allowance (≥ 85% of the model's tokens/mo used in Pi) turns the route
      into `quota`; ≥ 90% on a window or a limited window blocks it.
  - **What are you going to be doing? (work categories, pick one or more)** — chips for **Agent Programming Work**,
    **General Research**, **Building Video or Graphics** and **Music**; selecting any number re-ranks the picks and
    can change the top pick to the best fit for that workload mix. Each category has its own 0–100 fit score from the
    research snapshot (agent: coding-agent + engineering + coding strength; research: reasoning + context window +
    coding; graphics: reasoning + creative/vision signals + web/design arenas; music: reasoning + creative/multimodal
    signals, as neither provider lists a dedicated music model). A row of best-fit cards shows the best model for each
    category (click one to toggle it), and selecting a category raises the capability weight to 0.85 with the same
    safety penalty so quota room still matters.
  - **Best next choice when DeepSeek isn't the right pick** — up to four ranked fallback models from both providers
    (never Contributor/training-data models, never DeepSeek itself, one model per family so a model and its `-fast`
    or 1.4/1.5 sibling don't both show), each with a "why" line (`Top-tier coding · cheap on quota`), the provider,
    rate, context window, current quota/allowance usage, local Pi sessions, the research basis (`AA coding-agent
    49 · Design Arena code 1408 · …`), workload fit when selected, and the id to pick in Pi.
  - **Language profiles** — chips for `All-round`, `Python`, `TypeScript`, `JavaScript`, `Rust`, `Go`, `Blood` re-rank
    the fallbacks: Rust and Blood weight raw coding strength most (0.75 / 0.72), Go 0.68, Python 0.60,
    TypeScript/JavaScript 0.52 and also blend in the Design Arena web/full-stack score, All-round 0.62. Six summary
    cards show the best pick for each of your six languages at a glance (click one to switch to it).
  - **Research basis** — coding strength comes from a baked snapshot (Dec 2026) of the providers' own model
    descriptions, the Artificial Analysis indices (intelligence, coding-agent, engineering) and the Design Arena
    arena scores (code categories, full-stack, website) as published on OpenRouter, matched by model id, slug or
    display name (quantization suffixes like `-FP8` ignored). Models missing from the snapshot default to 50/100.
    Quota value, headroom and wait times come from the live snapshot (rates, estimated 5-hour requests, monthly caps
    or Go allowances, peak multipliers, plan meters and local Pi usage). Score = `(capability × w + quota value ×
    (1 − w)) × safety factor` where the safety factor is `0.7 + 0.3 × safety/100` and safety combines headroom with
    the recent-use runway.
- **`OpenCode Go Usage` tab** — 5-hour rolling, weekly and monthly allowance meters from OpenCode's live `/zen/go/v1/usage` API (`% used`, `% left`, progress bar, `OK` / `RATE LIMITED` status and reset countdown). Uses the `opencode-go` model provider's key decrypted read-only on the server from Pi Roam's local file vault (or `OPENCODE_API_KEY`); the key never leaves the server or appears in the snapshot. Has its own **Refresh** button and refreshes with the dashboard's global refresh / 20-second auto-refresh.
  - **Per-model limits & token rates** — every Go model's monthly dollar cap on Go (with Go Plus alongside), OpenCode's estimated requests per 5 hours, and live input/output/cache rates per 1M tokens from `/zen/go/v1/models` (with a built-in reference catalog fallback if `/models` is unreachable). Highlights scheduled price multipliers (e.g. DeepSeek's 2× weekday UTC peak windows) and shows the effective rate during peak.
  - **Your usage per model** — read-only aggregation of local Pi worker transcripts (`pi.assistant` token costs in the current billing month and last 5 hours) and active non-archived conversation model assignments, shown against each model's monthly dollar cap. Labeled as Pi-only estimates since usage outside Pi Roam (e.g. OpenCode CLI) isn't visible locally.
  - **When to switch & where to move** — a live recommendation banner escalates from `NO SWITCH NEEDED` → `EFFICIENCY TIP` / `PEAK RATE` → `SWITCH SOON` / `WATCH CAP` (rolling ≥ 75% or model cap ≥ 50% used in Pi) → `SWITCH NOW` (rate-limited, rolling ≥ 90%, monthly model cap ≥ 85% used in Pi, or monthly meter exhausted). Suggestions name concrete replacement models with their 5-hour throughput and monthly cap, and never auto-recommend `Contributor` models in the main advice (those are shown separately in the table with a prompt-training warning). Clicking a suggested model highlights it in the sortable/filterable table.
- **`Synthetic Go Usage` tab** — the synthetic.new subscription (the owner's **Go** plan):
  - **Live quota meters** from `GET https://api.synthetic.new/v2/quotas` (10-second timeout, `Authorization: Bearer`):
    `Plan / week` (percentage used, next regen and `+N%` regen note), `Subscription requests` (used / limit and reset
    countdown), `Search / hour`, plus any `rollingFiveHourLimit`, `weeklyTokenLimit` or `freeToolCalls` window the
    plan reports. Reset times use the viewer's device timezone.
  - **Weekly credit pool vs per-model monthly allowance** — a plain-language note in the advice panel and under the
    Go plan table: the shared weekly credit pool (all Go models together, regenerating slowly, e.g. `+2% next
    regen`) is the limit that gets hit first, separate from each model's own monthly token allowance (e.g. `DeepSeek
    V4.1 Flash 12/14: 280M / 811M monthly tokens used (34.5%), but the shared weekly credit pool is 91.7% used`).
  - **Go plan model table** — every model from the live `GET https://api.synthetic.new/openai/v1/models` catalog,
    grouped by Hugging Face slug so category aliases (`syn:large:text`, `syn:small:vision`, `infinite:small:vision`)
    sit under their real model. Columns: Go plan monthly token allowance and API-dollar value (e.g. GPT-OSS-120B
    `2.20B tokens/mo`, `$61 API value/mo`), **subscription-discounted rate** (`$/M in / out`, the rate the plan is
    deducted at) beside the usage-based rate, and your local Pi usage for the last 30 days (tokens, usage-based USD
    value, requests, and the % of that model's Go allowance used). Allowances and discounted rates are the built-in
    reference transcribed from Synthetic's pricing page; per-token usage-based prices, context lengths and display
    names come live. Filter by in-use / top allowances (≥ 1B/mo) / text, and sort by allowance, your usage, cheapest
    sub rate or name.
  - **When to switch & where to move** — escalates `NO SWITCH NEEDED` → `WATCH QUOTA` (a window ≥ 50% used) →
    `WATCH MODEL` (one model ≥ 50% through its own Go token allowance in Pi) / `SWITCH SOON` (≥ 75%) → `SWITCH NOW`
    (a window exhausted or ≥ 90%), naming the largest-allowance models to stretch the plan. Clicking a suggestion
    highlights its row. Local Pi usage is attributed read-only from worker transcripts (provider `synthetic`, or Pi
    Roam's `compatible` endpoint matched by model id) and non-archived conversations.
  - A key is found read-only from Pi's `models.json` (`providers.synthetic.apiKey`, plain or `$VAR`), then Pi's
    `auth.json` (`synthetic.key`), then `SYNTHETIC_API_KEY`. Like the OpenCode key it is redacted from every error and
    never enters the snapshot.
- **`AI Subscription Monitor` tab** — both subscriptions on one page, to decide whether to stay, drop a tier or move
  up (live snapshot data only; the plans are the constants in `subscriptions.ts`):
  - **Summary tiles** — **Plan cost** (`OpenCode Go Go $10 + Synthetic Standard $30 = $40/mo`), **7-day usage value
    (Pi)** with its 30-day projection, **7-day tokens / requests**, and **Value vs plan** (`30-day usage value ÷ plan
    cost`; under 1× means the plans cost more than pay-as-you-go would).
  - **When to change level** advice panel — one plain-language verdict across both accounts: `BOTH AT LIMIT` /
    `ONE AT LIMIT` (naming the provider at its limit, its reset countdown and what the other provider is at) /
    `WATCH` (a window at 75% or more) / `BELOW PLAN COST` / `ROOM TO WORK`. Below it, **the next tier up** per
    provider with its price and what it adds — OpenCode Go → **Go Plus $40/mo** (per-model monthly caps raised,
    mostly 4× with the flagship cap example) and Synthetic Standard → **Big $90/mo** (3× the Standard allowance with
    the top model's tokens/mo example) — plus the rules of thumb (move up at 75% of a weekly window in the first 3
    days or past ~2× plan price; drop below 1×).
  - **Both subscriptions side by side** — plan pill (`Go $10/mo`, `Standard $30/mo`), what the tier provides (model
    count, windows, caps/credit pool), live quota meters (OpenCode Go 5-hour rolling / weekly / monthly; Synthetic
    `Plan / week`, `Subscription requests`, …) with progress bars, status and reset countdown, and the last 7 days of
    local Pi usage (tokens, requests, API value and its monthly pace).
  - **Plan ladder** — every tier of both providers (Go / Go Plus; Go / Standard / Big) with its price, what it
    provides (e.g. `GLM-5.3 $200/mo` → `$400/mo` caps; `7.33B` → `22.00B tokens/mo` on the top allowance) and a
    `CURRENT` tag on the two plans in use.
  - **Model cost on the current plan** — every Synthetic model with an allowance, scaled from the Go-plan reference
    to the current plan (×3.33 for Standard), cheapest `$ per 1M tokens` first: allowance/mo, API value/mo, `$ / 1M
    tokens`, subscription input/output rate and this month's Pi usage with the % of allowance used.
- **`Host Stats` tab** — live host health, all read-only from `/proc`, `statfs` and Pi's own `store.sqlite`:
  - **Metric tiles** — one card each for **CPU** (busy %, per-core bars, load average, user/system/iowait split,
    model and core count), **Memory** (used % and GiB used / total, cache, buffers, free, swap when present), **Disk**
    (every real filesystem from `/proc/mounts` with usage bar, GiB used / total, free space and device) and
    **Network** (↓ in / ↑ out rates, total bytes and packets per interface from `/proc/net/dev`, loopback excluded).
  - **History graphs** — small inline SVG sparklines for CPU %, memory %, and network in/out, built from an in-memory
    ring of the last 60 samples the server took (one per refresh, so about 20 minutes at the 20-second auto-refresh;
    the history fills while the dashboard is open and resets when the plugin reloads).
  - **Agents** — every non-archived Pi Roam session on this Pi from the server store (`pi.sessions.agents`,
    `pi.sessions.conversations`, workspace titles and project names, provider names), joined with the live worker
    processes found under `/proc`: status pill `BUSY` (with what it is doing — `thinking`, `tools: codemode`, … —
    round count, elapsed time and queued messages), `IDLE` (worker loaded, waiting), `FAILED` / `STOPPED`,
    `OFFLINE` (not loaded), the model and provider, project folder, subagent count, worker PID, memory and CPU, and
    last activity. Summary chips count busy / loaded / offline / archived sessions.
  - **Top apps** — two side-by-side lists from `/proc/<pid>`: the top 10 processes by CPU % since the previous sample
    and the top 10 by RSS memory, each with its share bar, command line (token-like arguments such as `--token`,
    `--password`, `--api-key` masked as `…`) and a `PI WORKER` / `PI SERVER` tag for Pi Roam's own processes.
  - **Refresh** — the tab's Refresh button and the dashboard's global Refresh / 20-second auto-refresh take a new
    host sample (CPU and process percentages and network rates are deltas from the previous sample; the first sample
    takes a 150 ms warm-up reading so it already shows live numbers).
- **`Update log` tab** — `/home/pi_agent/pi-update.log` — last-modified timestamp, size and line count, parsed into recent update runs
  (newest first) with green **PASS** / red **FAIL** badges, per-step (`pi update` / `pi-roam update`) results,
  expandable per-run raw lines, a **View raw log** toggle for full file contents, and a **Refresh** button. When the
  log file has not been created yet (the cron job writes it on its first run), the dashboard says so and keeps
  refreshing cleanly.

The dashboard refreshes on open, automatically every 20 seconds (toggleable), and on demand with the **Refresh**
buttons.

## Opening it

- Click the **Status Dashboard** tile on **Home**, or pick **Status Dashboard** from Switch app / the corner app menu.
- Direct address: `/?app=ops.update-dashboard.dashboard` (Top Pick Now; other tabs: `/-/go`, `/-/synthetic`,
  `/-/monitor`, `/-/host`, `/-/log`, `/-/access`).

## Safety and permissions

- Read-only by design: it runs no commands at all. It reads `/home/pi_agent/pi-update.log` with
  `fs.stat`/`fs.readFile`. The Host tab reads `/proc` (`stat`, `cpuinfo`, `meminfo`, `loadavg`, `uptime`, `net/dev`,
  `mounts`, and each process's `stat`/`cmdline` plus the worker's open `fd` links to find its session), `statfs` for
  filesystem usage, `/etc/os-release`, and Pi's server `store.sqlite` read-only for session/agent rows; it never
  signals or inspects process memory and masks token-like command-line arguments before they enter the snapshot.
- Never uses `sudo`, never runs the update script, and writes no files of its own (the server holds the latest snapshot
  in memory only). The Top Pick Now tab adds no I/O of its own: it only re-reads the snapshot's OpenCode Go and
  Synthetic data (the research scoring table is built into the plugin). For OpenCode Go usage it opens the Pi's `store.sqlite` read-only, decrypts the `opencode-go` key
  in memory from the local file vault, and sends read-only HTTPS `GET` requests to
  `https://opencode.ai/zen/go/v1/usage` and `https://opencode.ai/zen/go/v1/models` (10-second timeout); the API key
  is zeroed from its temporary buffer and never included in the snapshot. For Synthetic usage it reads the key from
  Pi's `models.json` / `auth.json` (or `SYNTHETIC_API_KEY`) and sends read-only HTTPS `GET` requests to
  `https://api.synthetic.new/v2/quotas` and `https://api.synthetic.new/openai/v1/models` (10-second timeout). Per-model
  local usage estimates open worker and server `store.sqlite` files read-only and only sum token counts/costs/timestamps
  (never transcript text).
- Exposed to the Pi's owners and people on the owner's viewer allowlist (live role table). Session agents/workers and anonymous callers are denied.
- **Dashboard access panel** (owner-only, at the bottom of the dashboard): tick checkboxes to grant/revoke dashboard access for any person. Recovery sign-in links for a locked-out person live in **Settings → Tailscale access** (`tailscale.roam` ≥ 0.2.0, owner-only `sign-in-recovery` remote minting Pi Roam's native one-time device sign-in links for an EXISTING person row).

## Development

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page   # component tests + a full-page test at the app's address; needs Chrome/Chromium
npm run secret-scan # TruffleHog over this checkout and its git history
```

`npm run test:page` needs a Chrome/Chromium binary (`CHROMIUM_BIN` names one that is not on PATH; a user-space install
may also need its `LD_LIBRARY_PATH` and `FONTCONFIG_FILE` set in the environment first).

### Secret scan before every commit

The repository ships a **pre-commit hook** in `.githooks/pre-commit` that runs **TruffleHog** over the files being
committed and the whole git history, with `--no-update --no-verification --fail` (offline), and blocks the commit when
anything looks like a token, password or key. Enable it once per clone:

```sh
git config core.hooksPath .githooks
```

TruffleHog is found from `$TRUFFLEHOG_BIN`, then `PATH`, then `~/.local/bin/trufflehog`; if it is missing the commit is
refused with instructions rather than skipping the scan. No real credentials, personal e-mail addresses, hostnames or
IPs are in the code or its history: tests use obviously fake placeholders (`oc_sk_test_secret`, `syn_secret_key`,
`supersecretvalue`, …) and the history starts at the first public commit of this repository.

The full-page test names the machine's installed Pi Roam as `builtIn`: a facet's `/v1/web/<built-in>` contract imports
must resolve to a pi-roam outside this plugin's own `node_modules` (the dev copy inside it crosses the plugin build
boundary: "outside the plugin's root").
