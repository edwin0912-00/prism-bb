# Prism Status for BB

Find the worker waiting for a decision, see which tasks are still running and check when the last activity arrived. The panel reads an exported Orchid/Prism snapshot. It cannot start a job or approve one.

![Prism Status overview with a synthetic six-worker project](docs/overview.png)

[Inspect a worker](docs/lanes.png) · [Check provider availability](docs/providers.png) · [Orchid and Prism contracts](https://github.com/edwin0912-00/Orchid-Prism-Studio)

*Captured from the React panel with a synthetic snapshot in an isolated browser. The BB host supplied no live session data.*

## Install

    bb plugin install git:https://github.com/edwin0912-00/prism-bb.git@v0.1.0

Open **Prism Status** in the sidebar. Try **Lanes & Sessions** and select a waiting worker to read its last events. In **Tasks & Providers**, an unknown quota stays unknown. Switch to a local snapshot only after reviewing the file for sensitive content.

## Supported Prism snapshot formats

`src/adapter.ts` normalizes three read-only JSON contracts defined in `orchid-prism`:

1. **`runtime_snapshot`** (`prism_runtime_view.py::runtime_snapshot`): `project_id`, `project_name`, `lane_overview`, `lane_counts`, `group_activity`, `selected_lane`, `sessions`, `observations`, `next_cursor`, `observed_at`.
2. **`panel_snapshot`** (`orchid_mcp.py::prism_panel`): `project`, `projects`, `tasks`, `providers`, `runtime`, `revision`, `connection_state`, `observed_at`.
3. **`project_snapshot`** (`docs/implementation/prism-snapshot-fixture.json`): `ref` (`product_id: "prism"`), `revision`, `connection_state`, `observed_at`, and `data.{project, projects, tasks, providers}`.

## Safety and read-only guarantees

- **No live data access:** Never opens `~/.local/share/prism/orchid.sock`, never reads `access-token` or principal files, never opens Prism SQLite databases directly, and never makes outbound network calls.
- **No actions or running agents:** Exposes only two read-only RPC methods (`getDashboard`, `listProjects`) and registers zero agent tools, zero mutating endpoints, and zero background daemons.
- **Fail-closed snapshot file loader (`src/snapshot-source.ts`):**
  - Requires an absolute path to a regular file (`lstat` rejects symlinks, directories, FIFOs, and sockets).
  - Enforces a 2 MiB maximum file size.
  - Strips credential-shaped keys (`token`, `secret`, `password`, `authorization`, `cookie`, `api_key`, `apikey`, `credential`) before normalization.
- **Explicit synthetic captions:** Built-in example projects (`src/fixtures.ts`) use deterministic, isolated synthetic IDs and display a `SYNTHETIC FIXTURE` notice in the header.

## Setup

### 1. Build offline with the installed BB CLI

```sh
bb plugin build .
```

This writes `dist/server.js`, `dist/server.meta.json`, `dist/app.js`, `dist/app.css`, and `dist/app.meta.json` using the BB SDK (`>=0.6.255`) without requiring `npm install`.

### 2. Run tests

```sh
node --test tests/*.test.mjs
```

### 3. Check marketplace rules offline

```sh
bb plugin publish --check --offline .
```

### 4. Optional local installation into BB (not run automatically)

To try this plugin locally in BB later:

```sh
bb plugin install /path/to/prism-bb
```

Configure optional read-only snapshot file mode in BB plugin settings:

```sh
bb plugin config prism set mode snapshot-file
bb plugin config prism set snapshotPath /abs/path/to/exported-prism-snapshot.json
bb plugin config prism set staleAfterSeconds 900
```

Leave `mode` as `synthetic` (default) for portable example mode with no external files.

## Repository layout

```text
package.json              BB plugin manifest (engines, branding, server/app entries)
tsconfig.json             Strict TypeScript configuration
icon.svg                  Compact monochrome SVG plugin icon
server.ts                 Read-only BB plugin backend (settings, RPC, CLI)
app.tsx                   React dashboard panel registered in BB navPanel slot
dashboard.css             Scoped panel styles with BB theme variable fallbacks
src/types.ts              Normalized dashboard and Prism snapshot types
src/schema.ts             Standard Schema v1 RPC validators (zero 3rd-party deps)
src/adapter.ts            Secret sanitizer, schema detector, and snapshot normalizer
src/fixtures.ts           Isolated synthetic Prism fixtures (2 sample projects)
src/snapshot-source.ts    Fail-closed read-only file/fixture loader
tests/                    Unit and interface tests (node --test)
PLUGIN_OVERVIEW.md        Store listing overview
```

## Tested limitations

- **Read-only snapshot boundary:** This plugin does not connect to a live Prism Unix socket or poll live sessions automatically. To view real Prism state, export a snapshot JSON file and point `snapshotPath` at it, then click **Refresh**.
- **No mutations or agent dispatch:** Approving reviews, pausing queues, sending messages, or starting/canceling attempts must be performed in Prism directly.
- **Single-file snapshot scope:** In `snapshot-file` mode, project switching is limited to projects embedded in the configured snapshot file; switching to another project requires exporting its snapshot file.
- **Standalone typecheck requires devDependencies:** `bb plugin build` compiles TypeScript offline using BB's bundled esbuild, and `node --test` runs directly on Node 23+. Running `tsc --noEmit` locally requires installing `devDependencies` (`typescript`, `@get-bb/plugin-sdk`, `@types/react`, `@types/node`), which is intentionally omitted in offline/no-install environments.
- **No live BB host E2E install test run:** Live BB daemon registration and UI slot mounting were not mutated; verification covers offline `bb plugin build`, `bb plugin publish --check --offline`, automated Node unit/interface tests against the built bundle, and offline headless browser rendering of the dashboard DOM and CSS.

## Credits

Built against the [BB plugin SDK](https://www.npmjs.com/package/@get-bb/plugin-sdk) by Michael Yong (MIT) and React (MIT). BB supplies both at runtime.

## Authorship and rights

Original project code by [Edwin Novak](https://github.com/edwin0912-00). Publication grants no additional license to reuse, modify or redistribute this work. Existing licenses, contributor rights and third-party notices remain in effect.
