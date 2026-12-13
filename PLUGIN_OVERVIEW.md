Prism Status adds a read-only Orchid + Prism dashboard panel to BB.

It displays project status, lane states, native session cards, stream activity over the last hour, tasks, provider quota availability, and recent observations without connecting to live Prism sockets, running agents, or issuing mutating actions.

### Modes

- **Synthetic fixture mode (default):** Built-in isolated sample projects labeled as synthetic fixtures so the dashboard works out of the box with zero private data or live services.
- **Snapshot file mode (opt-in):** Reads a local exported Prism snapshot JSON file (`prism_runtime_snapshot`, `prism_panel`, or `prism-snapshot-fixture` envelope) configured in plugin settings (`snapshotPath`).

### Safety boundaries

- Strictly read-only: no mutating RPCs, no agent tools, no shell execution, no network calls, and no direct access to live Prism sockets, access tokens, or SQLite databases.
- Credential-shaped keys are stripped before rendering, and unverified provider quotas remain labeled `Unknown`.
