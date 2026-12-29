# Changelog

## [0.8.3]

- **New `AI Subscription Monitor` tab** (`/-/monitor`): both subscriptions (OpenCode Go and Synthetic) on one page to
  decide whether to stay, drop a tier or move up:
  - **Summary tiles** — combined plan cost ($10 Go + $30 Standard = $40/mo), 7-day usage value with the 30-day pace,
    7-day tokens/requests, and **value vs plan** (30-day usage value ÷ plan cost).
  - **When to change level** advice panel across both accounts — `BOTH AT LIMIT`, `ONE AT LIMIT`, `WATCH` (a window
    at ≥ 75%), `BELOW PLAN COST` or `ROOM TO WORK` — with the next tier up per provider (Go → Go Plus $40/mo mostly
    4× caps; Standard → Big $90/mo 3× the allowance), each with a concrete model example, plus the rules of thumb.
  - **Both subscriptions side by side** — plan pill, what the tier provides, live quota meters with bars and reset
    countdowns, and last 7 days of local Pi usage per provider.
  - **Plan ladder** — every tier of both providers with its price, what it provides and a `CURRENT` tag on the two
    plans in use; **Model cost on the current plan** — Synthetic allowances scaled from the Go reference to the
    current plan (×3.33 for Standard), cheapest $ per 1M tokens first, with subscription rates and Pi usage.
  - Plans and tiers live in `subscriptions.ts` (`CURRENT_PLANS` = `go` + `standard`; change the two ids when you
    change plan).

## [0.8.2]

- **Top Pick Now layout**: moved the "Best next choice when DeepSeek isn't the right pick" section (language chips, summary
  cards and ranked picks) up right after the work categories, ahead of the at-a-glance strip, answer banner and provider
  route table. Decision sections first; the detailed provider table last.

## [0.8.1]

- **Top Pick Now layout**: moved the decision-making sections to the top of the tab — "What are you going to be doing?"
  work categories (chips + best-fit cards), the at-a-glance strip, the answer banner and the ranked "Best next choice"
  (language chips, summary cards and picks) now come before the detailed provider route table. The header + Refresh
  stay first.

## [0.8.0]

- **Top Pick Now: headroom, recent usage and runway drive the pick.** Each provider route now carries:
  - **Available now** (what is left on each quota for the model),
  - **Recent use** (local Pi usage from worker transcripts: last 7 UTC days by day + rolling 24 hours, plus 7-day
    per-model tokens/USD/requests),
  - **Runway & safety** (projection to an **80% planning ceiling** instead of waiting for the 90% hard cutoff:
    Synthetic weekly pool against its ~14.3%/day regeneration and monthly allowance against token burn; OpenCode Go
    weekly/monthly/5h meters against their elapsed-window pace and reset times, plus the model's monthly cap against
    its 7-day spend), and a 0–100 **safety score** (55% headroom + 45% runway).
  - When both providers can serve DeepSeek, the higher safety score wins (Synthetic no longer wins by default); the
    answer explains the choice, and fallback picks now use the safety factor in their score.
- **What are you going to be doing?** Multi-select work categories — **Agent Programming Work**, **General
  Research**, **Building Video or Graphics**, **Music** — re-rank the picks and can switch the top pick to the best
  fit for the selected mix (e.g. Music picks Kimi K3, Research/Graphics pick SubQ Savant 1.4, Agent Programming keeps
  DeepSeek when it is healthy and cheapest). Best-fit cards per category are clickable toggles.
- **Blood** added as a language profile (and summary card) alongside Python, TypeScript, JavaScript, Rust and Go.
- Snapshot: `RecentUsage` (days, 7d/24h totals) for OpenCode Go and Synthetic; `pi7dSpendUsd`/`pi7dRequests` on Go
  models; `pi7dTokens`/`pi7dUsd`/`pi7dRequests` on Synthetic models.

## [0.7.1]

- First public repository (`jpj73ak/jpj-roam-status-dashboard`) with a fresh git history: earlier commits and
  fixture values that named real people, hosts or a tailnet were removed. Tests now use neutral placeholders.
- Removed the one-time allowlist auto-seed for specific people; dashboard viewers are granted only from the owner's
  **Access** panel on each Pi.
- Added `INSTALL.md`: installing on a Pi Roam from GitHub (git source or folder source), connecting OpenCode Go and
  Synthetic providers, access control, updating, and a recovery checklist for a new machine.
- Added the TruffleHog pre-commit secret scan (`.githooks/pre-commit`, `npm run secret-scan`): scans the files in
  each commit and the whole git history and blocks the commit when a secret is found.
- Added `LICENSE` (MIT) and the `repository` field in `package.json`.

## [0.7.0]

- **Top Pick Now** tab has a new at-a-glance strip at the top with three cards side by side:
  - **In use now** — each model Pi's non-archived sessions are set to (grouped by provider and model, aliases merged),
    with session counts, busy / idle / offline workers from the live host agents, the route's current status (e.g.
    `PEAK 2×`, `PLAN / WEEK HIGH`), the per-1M rate and `TOP PICK` / `SAVE PICK` tags.
  - **Top pick now** — the model to use right now: the preferred DeepSeek V4.1 Flash 1214 when usable, otherwise
    the best usable fallback, with its badge, reason, rate, `IN USE` tag and the id to pick in Pi.
  - **Top alternative to save** — the best quota-value usable model (coding capability ≥ 70) with its rate beside the
    top pick's rate.
- `RecommendResult` gains `inUse`, `topPick` and `savePick`; `ModelRouteInfo` gains `shortRateText`.
- **Synthetic Go Usage** tab now explains the two meters plainly: a "Weekly credit pool vs per-model monthly
  allowance" note appears in the advice panel and under the Go plan table, e.g. `DeepSeek V4.1 Flash 12/14: 280M /
  811M monthly tokens used (34.5%), but the shared weekly credit pool is 91.7% used`, so a nearly-empty weekly
  credit pool no longer looks like a contradiction with a mostly-unused per-model monthly allowance.

## [0.6.1]

- Tab names and order: **Recommended Now** is now **Top Pick Now**, **Host** is now **Host Stats**, and **Host Stats**
  moved to sit after **Synthetic Go Usage** and before the **Update log** (its address stays `/-/host`).

## [0.6.0]

- New **Host** tab (at `/-/host`, after Recommended Now): live host health from `/proc` and `statfs` — read-only, no
  commands.
  - CPU tile: busy %, per-core bars, load average, user/system/iowait split, model and core count.
  - Memory tile: used/total GiB and %, cache, buffers, free, swap when present.
  - Disk tile: every real filesystem from `/proc/mounts` with usage bar, GiB used/total, free space and device.
  - Network tile: ↓ in / ↑ out rates and totals per interface from `/proc/net/dev`.
  - History graphs: inline SVG sparklines (last 60 samples, ~20 min at the 20s auto-refresh) for CPU %, memory %
    and network in/out.
  - Agents: every non-archived Pi Roam session with status (BUSY with its current step, rounds, elapsed time and
    queued messages / IDLE loaded / FAILED / STOPPED / OFFLINE), model, provider, project, subagent count, worker
    PID, memory, CPU and last activity — joined with live `worker.js` processes found under `/proc`.
  - Top apps: top 10 processes by CPU and by memory, with share bars, redacted command lines (token-like arguments
    masked) and PI WORKER / PI SERVER tags.
- Snapshot gains `hostInfo` (CPU, memory, disks, network, processes, agents, agent counts, history).
- README and descriptions updated; `test/host.test.ts` covers /proc parsing, sampler deltas/history, redaction and
  the agent join; component and full-page tests cover the new tab.

## [0.5.0]

- New **Recommended Now** tab (the dashboard's start tab): decides whether the owner's preferred model DeepSeek
  V4.1 Flash 1214 is best used now — and on which provider (Synthetic Go vs OpenCode Go) — or how long to wait:
  `USE DEEPSEEK NOW`, `PEAK 2× FOR h m` with a live countdown to flat rate, `WAIT …` with the soonest reset, or
  `DEEPSEEK NOT AVAILABLE`, plus the exact Pi model id to pick.
- DeepSeek route table: per-provider status (ok / peak / plan high / rate limited / model cap high / allowance high /
  not configured), plan vs usage-based rate, quota/allowance line and local reset times.
- Fallback ranking: up to four best next-choice models from both providers (Contributor/training models and DeepSeek
  itself excluded, one model per family), with coding-strength research, rates, context, usage and Pi pick hints.
  Language profile chips (All-round, Python, TypeScript, JavaScript, Rust, Go) re-rank the list; summary cards show
  the best pick per language.
- Research snapshot baked into `recommend.ts` (provider descriptions, Artificial Analysis indices, Design Arena arena
  scores, Dec 2026); capability, quota value and headroom scoring.
- `GoModelInfo` and `SyntheticModelInfo` carry the provider's live one-line model `description` (with reference
  fallback copy).
- The other tabs keep their addresses: `/-/go`, `/-/synthetic`, `/-/log`, `/-/access`.

## [0.4.1]

- Tab labels are now **OpenCode Go Usage** and **Synthetic Go Usage**.

## [0.4.0]

- The Status Dashboard now uses **page tabs**: **OpenCode Go**, **Synthetic**, **Update log** and **Access**
  (owners only). The open tab lives in the app's address (`/-/synthetic`, `/-/log`, `/-/access`), so Back returns to
  the previous tab and a reload lands on it.
- New **Synthetic** tab for the synthetic.new **Go** subscription: live quota meters from `/v2/quotas` (Plan / week,
  Subscription requests, Search / hour), the Go plan per-model table (monthly token allowance, API value,
  subscription-discounted vs usage-based rates, live from `/openai/v1/models` with aliases grouped under their model),
  local Pi usage for the last 30 days, and the same "when to switch models" advice with allowance-stretch picks.
  The Synthetic key is read read-only from Pi's `models.json`, `auth.json` or `SYNTHETIC_API_KEY` and is redacted.
- Shared view pieces moved to `ui.tsx`; the Synthetic tab lives in `synthetic-view.tsx`.

## [0.3.1]

- OpenCode Go peak windows, peak countdowns and all other times now render in the **viewer's own device
  timezone** (was: server UTC). The advice banner counts down to when an active peak (e.g. DeepSeek 2×) ends in
  your local time, the per-model table shows each model's schedule in your time plus the next peak start, and
  the original UTC rule stays available on hover.

## [0.3.0]

- Removed the `pi-roam status` / version and `Tailscale access` sections (visible in Session Info and the Tailscale
  Roam panel); the plugin now runs no commands at all — it only reads the update log and OpenCode Go's APIs.

## [0.2.0]

- OpenCode Go section now shows per-model monthly dollar caps (Go and Go Plus), estimated requests per 5 hours,
  live input/output/cache token rates, and scheduled peak multipliers (e.g. DeepSeek's 2× weekday UTC windows).
- Adds a live model-switch recommendation banner driven by shared meter pressure, per-model monthly cap usage
  estimated from local Pi session transcripts, active session model assignments and peak-rate windows.
- Adds a sortable/filterable per-model limits table with click-to-highlight from suggested models.

## [0.1.0]

- Initial release: owner-only read-only VPS status dashboard app and Home tile showing `pi --version`,
  `pi-roam --version`, `pi-roam status` (build, live uptime, start time) and parsed `/home/pi_agent/pi-update.log`
  update runs with pass/fail badges, last-modified timestamp, raw views and Refresh buttons.
