# Installing / recovering the Status Dashboard

`jpj-roam-status-dashboard` is the source repository of the Pi Roam plugin **`ops.update-dashboard`** (title
*Status Dashboard*): a read-only live dashboard with page tabs for **Top Pick Now**, **OpenCode Go Usage**,
**Synthetic Go Usage**, **Host Stats**, the **Update log** and an owner-only **Access** panel.

This guide is written so the plugin can be rebuilt from scratch on a fresh Pi Roam instance (a new machine, a
recovered server) without guessing anything. Everything it needs lives in this repository; its only state on a Pi is
the dashboard viewer allowlist (see [What lives where](#what-lives-where)).

Repository: <https://github.com/jpj73ak/jpj-roam-status-dashboard>

## Requirements

- A running **Pi Roam ≥ 1.12.0** (`@earendil-works/pi-roam` peer range is `^1.12.0`). Check with
  `pi-roam status`.
- **Linux** for the `Host Stats` tab (`/proc`, `statfs`). On macOS or any host without readable `/proc` the tab says
  *Host stats unavailable* and the other tabs still work.
- Pi Roam's service user/home is **`pi_agent`** and **`/home/pi_agent`** unless you change the constants below. The
  plugin reads these paths by default:
  - `/home/pi_agent/pi-update.log` — Update log tab (`UPDATE_LOG_PATH` in `collect.ts`)
  - `/home/pi_agent/.local/share/pi/pis/*/server/store.sqlite` — OpenCode Go key lookup, local Pi usage estimates,
    the Agents list (`PI_AGENT_HOME` in `collect.ts` and `host.ts`; `PI_ROAM_DATA_DIR` overrides the data dir)
  - `/home/pi_agent/.config/pi/server/*/models.json` (or `PI_CONFIG_DIR`) — Synthetic API key
  - `/home/pi_agent/.pi/agent/auth.json` (or `PI_CODING_AGENT_DIR`) — Synthetic API key fallback
  - `/proc`, `/etc/os-release` — Host Stats
  If your Pi Roam runs as another Unix user or its home is not `/home/pi_agent`, edit `PI_AGENT_HOME` in `collect.ts`
  and `host.ts` and `UPDATE_LOG_PATH` in `collect.ts` to match, then apply (they are the only hard-coded host paths).
- **Node ≥ 26.15.1** (with npm) only for development and the test suites; Pi Roam bundles its own Node for running
  the plugin. Building the plugin is done by Pi Roam.
- Optional: **TruffleHog 3.x** for the pre-commit secret scan during development (a single binary from
  <https://github.com/trufflesecurity/trufflehog>).

## Install on a Pi Roam (recommended: directly from GitHub)

On the Pi's machine, as the user Pi Roam runs as (`pi_agent`):

```sh
pi-roam plugin install git:github.com/jpj73ak/jpj-roam-status-dashboard --yes
```

That fetches the repository, runs the candidate checks, installs the plugin's dependencies into Pi Roam's copy, adds
it as a plugin source, builds it and rolls it out to the server, workers and pages. If you would rather see the
preview first, drop `--yes` (or use **Plugins → Add plugin** and enter
`git:github.com/jpj73ak/jpj-roam-status-dashboard`).

Check it is loaded:

```sh
pi-roam plugin list          # row: ops.update-dashboard, on, loaded (source git:github.com/jpj73ak/jpj-roam-status-dashboard)
pi-roam plugin sources       # the source, its ref/commit and state
```

If it installed but is switched off: `pi-roam plugin on ops.update-dashboard`.

### Install as a folder source (development, or offline recovery)

Use this when you want to edit the code or copy it from a local checkout:

```sh
mkdir -p ~/Pi_Roam
git clone https://github.com/jpj73ak/jpj-roam-status-dashboard.git ~/Pi_Roam/jpj-roam-status-dashboard
cd ~/Pi_Roam/jpj-roam-status-dashboard
npm install --ignore-scripts
pi-roam plugin install "$PWD" --yes
```

A folder source is watched: edit, then run `pi-roam apply` (or **Apply** on the Plugins page). Pi Roam never runs
`npm install` in your folder, so run `npm install --ignore-scripts` there again whenever `package.json` changes.
(The same steps work for a bare copy restored from a backup: put the folder in `~/Pi_Roam/`, run `npm install`, then
`pi-roam plugin install "$PWD" --yes`.)

### Pin a version

A git source follows the default branch unless you pin it. Pin a release by tag or commit:

```sh
pi-roam plugin install git:github.com/jpj73ak/jpj-roam-status-dashboard@tags/v0.7.1 --yes
# or a full commit: git:github.com/jpj73ak/jpj-roam-status-dashboard@<40-hex-commit>
```

## After installing: open it and connect the providers

1. **Open the dashboard**: the **Status Dashboard** tile on **Home**, the app switcher, or the direct address
   `/?app=ops.update-dashboard.dashboard` (tabs have their own addresses: `/-/go`, `/-/synthetic`, `/-/host`,
   `/-/log`, `/-/access`; no segment is Top Pick Now). The page also opens from the **Status Dashboard** item an
   agent can make in a project (`ops__update_dashboard__monitor__make`).
2. **Model providers** (read-only; the keys never leave the server or enter the snapshot):
   - **OpenCode Go Usage** uses the Pi model provider **`opencode-go`** (add it under Settings → model providers, or
     set the `OPENCODE_API_KEY` environment variable for the Pi's service). Without a key the tab shows
     `NOT CONFIGURED`. It only calls `GET https://opencode.ai/zen/go/v1/usage` and `/v1/models` with that key.
   - **Synthetic Go Usage** looks for a **`synthetic`** provider in Pi's `models.json` (`providers.synthetic.apiKey`,
     plain or `$VAR`), then Pi's `auth.json` (`synthetic.key`), then `SYNTHETIC_API_KEY`. In Pi Roam this is usually
     an OpenAI-compatible provider named `synthetic` with base URL `https://api.synthetic.new/openai/v1` and your
     Synthetic API key. Without a key the tab shows `NOT CONFIGURED`. It only calls `GET
     https://api.synthetic.new/v2/quotas` and `/openai/v1/models`.
   - **Top Pick Now** needs nothing extra: it reads the same two providers' data and has its own built-in research
     snapshot. Its preferred model is `PREFERRED_MODEL` in `recommend.ts` (default **DeepSeek V4.1 Flash 1214**).
   - **Update log** reads `/home/pi_agent/pi-update.log` if it exists; otherwise it says the log has not been created
     yet (normally written by the scheduled `update-pi.sh` cron job).
   - **Host Stats** needs no configuration on Linux.
3. **Add viewers** (optional): the Pi owner always sees everything. To let other people see the dashboard, open the
   **Access** tab and tick them. Only the owner sees the Access tab; session agents/workers and anonymous callers are
   always denied. Fresh installs start with no non-owner viewers on the list — the allowlist is per-person and manual.

## What lives where

- **Code**: this GitHub repository (`jpj73ak/jpj-roam-status-dashboard`) — the source of truth and the backup.
- **Plugin state on the Pi**: nothing outside Pi Roam's own databases. The plugin writes no files of its own, and the
  latest snapshot (host stats history, cached provider data) lives in the server's memory only. The dashboard viewer
  allowlist (`viewers`, `known-people`) is two small tables in the Pi's server store; to restore it on a new machine,
  re-tick the people in the **Access** tab after installing.
- **Secrets**: never stored by the plugin. It only reads the provider keys from Pi's own configuration/vault at
  refresh time, uses them for the read-only GETs above, and redacts them from every error message.
- **Secrets in this repository**: none. Test fixtures use obviously fake placeholder keys (`oc_sk_test_secret`,
  `syn_secret_key`, `supersecretvalue`, …); no real token, password, personal e-mail, hostname or IP is committed, and
  the git history was started fresh for publication so earlier internal experiments are not in it. Every commit runs
  TruffleHog (see below).

## Updating

- Git source: `pi-roam plugin update git:github.com/jpj73ak/jpj-roam-status-dashboard --yes` (or **Check for updates
  → Update** on the Plugins page; Pi Roam also checks updateable sources daily). For a pinned tag/commit, install the
  new pin explicitly.
- Folder source: `cd ~/Pi_Roam/jpj-roam-status-dashboard && git pull && npm install --ignore-scripts && pi-roam apply`.
- Changes are listed in [CHANGELOG.md](CHANGELOG.md); the Plugins page shows "What's new" for a newer version.

## Recovery checklist for a new machine

1. Install Pi Roam and sign in as the owner.
2. Add the model providers: OpenCode Go (`opencode-go`) and, if you use it, the `synthetic` compatible provider
   (base URL `https://api.synthetic.new/openai/v1` + your key).
3. Install this plugin:
   `pi-roam plugin install git:github.com/jpj73ak/jpj-roam-status-dashboard --yes`.
4. Confirm: `pi-roam plugin list` shows `ops.update-dashboard` on and `loaded`; open the dashboard from **Home**.
5. Check the tabs: Top Pick Now shows a DeepSeek verdict (or says which provider is not configured), OpenCode Go
   Usage / Synthetic Go Usage show `OK`, Host Stats shows CPU / memory / disk / network, Update log shows runs (or
   that the log is absent until the update cron writes it).
6. Use **Access** to re-add the people who should see the dashboard.
7. If the new machine is not Linux, or Pi Roam's user is not `pi_agent`, see Requirements above.

## Development

```sh
npm install --ignore-scripts
npm run format        # Biome writes Pi Roam's formatting
npm run check         # tsc, Biome, pi-roam plugin check
npm test              # server and logic tests
npm run test:page     # component + full-page tests in Chrome/Chromium (needs CHROMIUM_BIN)
```

On a headless Linux box without a system Chrome, point `CHROMIUM_BIN` at any Chromium/Chrome binary (and its
`LD_LIBRARY_PATH` / `FONTCONFIG_FILE` if it is a user-space install). The full-page tests name the machine's installed
Pi Roam as `builtIn` so the page builds against the running Pi Roam, not this repository's dev copy.

### Secret scan and the pre-commit hook

Every commit is scanned for secrets with **TruffleHog** before it is created. Enable the hook once per clone
(a folder source clone needs this too):

```sh
git config core.hooksPath .githooks
```

Then `git commit` runs `.githooks/pre-commit`, which:

- scans every file in the commit (tracked + staged) with `trufflehog filesystem`, and
- scans the whole git history with `trufflehog git` (so nothing already committed slips through),
- uses `--no-update --no-verification` (no network) and `--fail --fail-on-scan-errors`, and
- **blocks the commit** with the TruffleHog findings when anything looks like a token, key or password.

TruffleHog is found from `$TRUFFLEHOG_BIN`, then `PATH`, then `~/.local/bin/trufflehog`. If it is missing, the
commit is refused with instructions instead of silently skipping the scan. Run the same scan by hand any time with
`npm run secret-scan`. If you ever truly must bypass it: `git commit --no-verify` (and then fix it).

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| OpenCode Go or Synthetic tab says `NOT CONFIGURED` | Add the provider key in Pi (see "After installing"), or start Pi with `OPENCODE_API_KEY` / `SYNTHETIC_API_KEY` in its environment; press Refresh. |
| Host Stats says `Host stats unavailable: Cannot read /proc/stat` | Not a Linux host (or `/proc` is not readable by the Pi user); the tab is Linux-only. |
| Update log says the file does not exist yet | Expected until the update job writes `/home/pi_agent/pi-update.log`; it is optional. |
| Edited code in a folder source but the page looks the same | Run `pi-roam apply`, then reload the dashboard page. |
| `pi-roam plugin install` refuses the plugin | Needs Pi Roam ≥ 1.12.0; run `pi-roam plugin check .` in the checkout to see what it objects to. |
| Commit blocked: "trufflehog not found" | Install TruffleHog or set `TRUFFLEHOG_BIN=/path/to/trufflehog`. |
| Commit blocked: TruffleHog found a secret | Remove the secret (rotate it if it was real), stage the fix, commit again. Do not use `--no-verify`. |
| A viewer cannot open the dashboard | The owner ticks them on the **Access** tab; non-owners never see Access. |
