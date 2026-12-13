import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { definePluginApp, useRpc } from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "./server.ts";
import {
  filterLanes,
  formatLaneStateLabel,
  formatRelativeAge,
} from "./src/adapter.ts";
import type {
  DashboardDataMode,
  DashboardResponse,
  LaneFilter,
  PrismDashboardView,
  PrismLaneView,
} from "./src/types.ts";
import "./dashboard.css";

type ActiveTab = "overview" | "lanes" | "tasks";

const ATTENTION_STATES = new Set([
  "waiting_on_approval",
  "blocked",
  "failed",
  "stale",
]);

function bucketLevel(events: number): "0" | "1" | "2" | "3" {
  if (events <= 0) return "0";
  if (events <= 2) return "1";
  if (events <= 4) return "2";
  return "3";
}

function formatClock(epochSeconds: number | null): string {
  if (epochSeconds === null || !Number.isFinite(epochSeconds)) return "Unknown";
  return new Date(epochSeconds * 1000).toISOString().slice(11, 19) + " UTC";
}

export interface PrismDashboardProps {
  initialData?: DashboardResponse | null;
}

export function PrismDashboard({ initialData = null }: PrismDashboardProps) {
  const rpc = useRpc<typeof rpcContract>();
  const [mode, setMode] = useState<DashboardDataMode | undefined>(undefined);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [selectedLaneId, setSelectedLaneId] = useState<string | null>(null);
  const [tab, setTab] = useState<ActiveTab>("overview");
  const [filter, setFilter] = useState<LaneFilter>("all");
  const [search, setSearch] = useState("");
  const [response, setResponse] = useState<DashboardResponse | null>(initialData);
  const [loading, setLoading] = useState(initialData === null);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const generation = useRef(0);

  const fetchSnapshot = useCallback(
    async (
      nextMode?: DashboardDataMode,
      nextProjectId?: string | null,
      nextLaneId?: string | null,
    ) => {
      const token = ++generation.current;
      setLoading(true);
      try {
        const res = (await rpc.call("getDashboard", {
          mode: nextMode,
          projectId: nextProjectId ?? null,
          selectedLaneId: nextLaneId ?? null,
        })) as DashboardResponse;
        if (token !== generation.current) return;
        setResponse(res);
        setRpcError(null);
        if (res.ok) {
          setMode(res.dashboard.source.mode);
          setProjectId(res.dashboard.project.id);
          setSelectedLaneId(res.dashboard.selectedLaneId);
        }
      } catch (err) {
        if (token !== generation.current) return;
        setRpcError(err instanceof Error ? err.message : String(err));
      } finally {
        if (token === generation.current) setLoading(false);
      }
    },
    [rpc],
  );

  useEffect(() => {
    if (initialData !== null) return;
    void fetchSnapshot(undefined, null, null);
    return () => {
      generation.current += 1;
    };
  }, [fetchSnapshot, initialData]);

  const dashboard: PrismDashboardView | null =
    response && response.ok ? response.dashboard : null;

  const visibleLanes = useMemo(
    () => (dashboard ? filterLanes(dashboard.lanes, filter, search) : []),
    [dashboard, filter, search],
  );

  const selectedLane: PrismLaneView | null = useMemo(() => {
    if (!dashboard) return null;
    return (
      dashboard.lanes.find((lane) => lane.id === selectedLaneId) ??
      dashboard.lanes.find((lane) => lane.id === dashboard.selectedLaneId) ??
      dashboard.lanes[0] ??
      null
    );
  }, [dashboard, selectedLaneId]);

  const attentionLanes = useMemo(
    () =>
      dashboard
        ? dashboard.lanes.filter((lane) => ATTENTION_STATES.has(lane.state))
        : [],
    [dashboard],
  );

  const groupSummaries = useMemo(() => {
    if (!dashboard) return [];
    const map = new Map<
      string,
      { id: string; label: string; total: number; running: number; attention: number }
    >();
    for (const lane of dashboard.lanes) {
      const entry = map.get(lane.groupId) ?? {
        id: lane.groupId,
        label: lane.groupLabel,
        total: 0,
        running: 0,
        attention: 0,
      };
      entry.total += 1;
      if (lane.state === "running") entry.running += 1;
      if (ATTENTION_STATES.has(lane.state)) entry.attention += 1;
      map.set(lane.groupId, entry);
    }
    return Array.from(map.values());
  }, [dashboard]);

  const switchMode = (nextMode: DashboardDataMode) => {
    setMode(nextMode);
    setProjectId(null);
    setSelectedLaneId(null);
    void fetchSnapshot(nextMode, null, null);
  };

  const switchProject = (nextProjectId: string) => {
    setProjectId(nextProjectId);
    setSelectedLaneId(null);
    void fetchSnapshot(mode, nextProjectId, null);
  };

  const inspectLane = (laneId: string, openLanesTab = false) => {
    setSelectedLaneId(laneId);
    if (openLanesTab) setTab("lanes");
  };

  return (
    <main
      className="prism-bb"
      data-bb-plugin="prism"
      data-bb-plugin-root="prism"
    >
      <header className="prism-top">
        <div className="prism-brand">
          <span className="prism-mark" aria-hidden="true">
            ◇
          </span>
          <div>
            <h1>Prism Status</h1>
            <p className="prism-subtitle">
              {dashboard
                ? dashboard.project.name
                : "Read-only Orchid + Prism runtime dashboard"}
            </p>
          </div>
        </div>

        <div className="prism-controls">
          <div className="prism-mode-group" role="group" aria-label="Snapshot source">
            <button
              type="button"
              className="prism-btn"
              aria-pressed={(mode ?? dashboard?.source.mode ?? "synthetic") === "synthetic"}
              onClick={() => switchMode("synthetic")}
            >
              Synthetic fixture
            </button>
            <button
              type="button"
              className="prism-btn"
              aria-pressed={(mode ?? dashboard?.source.mode) === "snapshot-file"}
              onClick={() => switchMode("snapshot-file")}
            >
              Snapshot file
            </button>
          </div>

          {dashboard && dashboard.projects.length > 1 && (
            <label className="prism-select-wrap">
              <span className="prism-sr">Project</span>
              <select
                aria-label="Project"
                className="prism-select"
                value={dashboard.project.id}
                onChange={(e) => switchProject(e.target.value)}
              >
                {dashboard.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <button
            type="button"
            className="prism-btn"
            disabled={loading}
            onClick={() => void fetchSnapshot(mode, projectId, selectedLaneId)}
          >
            {loading ? "Loading..." : "Refresh"}
          </button>
        </div>
      </header>

      {dashboard && (
        <section
          className={
            dashboard.source.isSynthetic
              ? "prism-banner prism-banner-fixture"
              : dashboard.source.stale
                ? "prism-banner prism-banner-stale"
                : "prism-banner"
          }
          aria-label="Snapshot source notice"
        >
          <span className="prism-pill">
            {dashboard.source.isSynthetic ? "SYNTHETIC FIXTURE" : "READ-ONLY SNAPSHOT"}
          </span>
          <span className="prism-banner-text">{dashboard.source.caption}</span>
          <span className="prism-banner-meta">
            Schema: {dashboard.source.variant} · Observed:{" "}
            {formatClock(dashboard.source.observedAt)} (
            {dashboard.source.isSynthetic
              ? "static fixture timestamp"
              : formatRelativeAge(dashboard.source.ageSeconds)}
            )
            {dashboard.source.stale ? " · Stale" : ""}
          </span>
        </section>
      )}

      {rpcError && (
        <div role="alert" className="prism-error">
          <strong>Failed to load dashboard:</strong> {rpcError}
        </div>
      )}

      {response && !response.ok && (
        <section role="alert" className="prism-error-card">
          <h2>Snapshot unavailable ({response.code})</h2>
          <p>{response.error}</p>
          <p className="prism-muted">
            Configure an exported Prism snapshot JSON path in BB plugin settings (
            <code>snapshotPath</code>), or inspect the built-in synthetic fixture mode.
          </p>
          <button
            type="button"
            className="prism-btn"
            onClick={() => switchMode("synthetic")}
          >
            Open synthetic fixture mode
          </button>
        </section>
      )}

      {loading && !dashboard && !rpcError && (!response || response.ok) && (
        <p role="status" className="prism-muted">
          Loading Prism snapshot...
        </p>
      )}

      {dashboard && (
        <>
          <nav className="prism-tabs" role="tablist" aria-label="Dashboard sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "overview"}
              onClick={() => setTab("overview")}
            >
              Overview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "lanes"}
              onClick={() => setTab("lanes")}
            >
              Lanes &amp; Sessions ({dashboard.summary.totalLanes})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "tasks"}
              onClick={() => setTab("tasks")}
            >
              Tasks &amp; Providers ({dashboard.tasks.length + dashboard.providers.length})
            </button>
          </nav>

          {tab === "overview" && (
            <section className="prism-stack" aria-label="Project overview">
              {dashboard.project.goal && (
                <div className="prism-goal">
                  <span className="prism-label">Project goal</span>
                  <p>{dashboard.project.goal}</p>
                </div>
              )}

              <div className="prism-summary">
                <article className="prism-stat">
                  <strong>{dashboard.summary.running}</strong>
                  <span>Running</span>
                </article>
                <article className="prism-stat">
                  <strong>{dashboard.summary.attention}</strong>
                  <span>Needs attention</span>
                </article>
                <article className="prism-stat">
                  <strong>{dashboard.summary.awaitingReview}</strong>
                  <span>Awaiting review</span>
                </article>
                <article className="prism-stat">
                  <strong>{dashboard.summary.accepted}</strong>
                  <span>Accepted</span>
                </article>
              </div>

              {attentionLanes.length > 0 && (
                <section className="prism-panel prism-attention">
                  <div className="prism-section-head">
                    <h2>Attention queue ({attentionLanes.length})</h2>
                    <small>Read-only triage — resolve in Prism</small>
                  </div>
                  <div className="prism-attention-list">
                    {attentionLanes.map((lane) => (
                      <button
                        key={lane.id}
                        type="button"
                        className="prism-attention-item"
                        onClick={() => inspectLane(lane.id, true)}
                      >
                        <div>
                          <strong>{lane.label}</strong>
                          <span className="prism-state-tag" data-state={lane.state}>
                            {formatLaneStateLabel(lane.state)}
                          </span>
                        </div>
                        <small>
                          {lane.runtime} · {lane.groupLabel}
                          {lane.stateReason ? ` — ${lane.stateReason}` : ""}
                        </small>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              <section className="prism-panel">
                <div className="prism-section-head">
                  <h2>Lane map</h2>
                  <small>
                    {dashboard.lanes.length} visible
                    {dashboard.hiddenLaneCount > 0
                      ? ` · ${dashboard.hiddenLaneCount} hidden`
                      : ""}
                    {dashboard.unidentifiedWorkerActivityCount > 0
                      ? ` · ${dashboard.unidentifiedWorkerActivityCount} unidentified worker event`
                      : ""}
                  </small>
                </div>

                {dashboard.lanes.length > 0 ? (
                  <div
                    className="prism-matrix"
                    role="group"
                    aria-label="Observed lane states"
                  >
                    {dashboard.lanes.map((lane) => (
                      <button
                        key={lane.id}
                        type="button"
                        data-state={lane.state}
                        data-selected={selectedLane?.id === lane.id}
                        title={`${lane.label} (${formatLaneStateLabel(lane.state)} · ${lane.runtime})`}
                        aria-label={`${lane.label}, ${formatLaneStateLabel(lane.state)}`}
                        onClick={() => inspectLane(lane.id, true)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="prism-muted">No lanes recorded in this snapshot.</p>
                )}

                <div className="prism-legend">
                  <span>
                    <i data-state="running" /> Running
                  </span>
                  <span>
                    <i data-state="blocked" /> Attention
                  </span>
                  <span>
                    <i data-state="native_done_awaiting_review" /> Awaiting review
                  </span>
                  <span>
                    <i data-state="accepted" /> Accepted
                  </span>
                  <span>
                    <i data-state="failed" /> Failed
                  </span>
                  <span>
                    <i data-state="queued" /> Queued / Unknown
                  </span>
                </div>

                {groupSummaries.length > 0 && (
                  <div className="prism-groups">
                    {groupSummaries.map((group) => (
                      <div key={group.id} className="prism-group-chip">
                        <strong>{group.label}</strong>
                        <small>
                          {group.total} lanes · {group.running} running · {group.attention}{" "}
                          attention
                        </small>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {dashboard.groupActivity.length > 0 && (
                <section className="prism-panel">
                  <div className="prism-section-head">
                    <h2>Activity over last hour</h2>
                    <small>5-minute buckets per stream</small>
                  </div>
                  <div className="prism-time-axis">
                    <span>-60m</span>
                    <span>-45m</span>
                    <span>-30m</span>
                    <span>-15m</span>
                    <span>Snapshot</span>
                  </div>
                  <div className="prism-time-rows">
                    {dashboard.groupActivity.map((group) => (
                      <div key={group.id} className="prism-time-row">
                        <strong title={group.label}>{group.label}</strong>
                        <div className="prism-time-track">
                          {group.buckets.map((bucket) => (
                            <span
                              key={bucket.at}
                              data-level={bucketLevel(bucket.events)}
                              title={`${bucket.events} events, ${bucket.accepted} accepted`}
                            >
                              {bucket.accepted > 0 ? "✓" : ""}
                            </span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </section>
          )}

          {tab === "lanes" && (
            <section className="prism-stack" aria-label="Lanes and native sessions">
              <div className="prism-lane-layout">
                <section className="prism-panel">
                  <input
                    type="search"
                    className="prism-search"
                    aria-label="Filter lanes"
                    placeholder="Filter by label, runtime, group, or session..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <div className="prism-filters" role="group" aria-label="Lane state filter">
                    {(
                      [
                        ["all", "All"],
                        ["running", "Running"],
                        ["attention", "Attention"],
                        ["review", "Review"],
                        ["accepted", "Accepted"],
                      ] as Array<[LaneFilter, string]>
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={filter === key}
                        onClick={() => setFilter(key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="prism-muted">
                    Showing {visibleLanes.length} of {dashboard.lanes.length} lanes
                  </p>
                  <div className="prism-lane-list">
                    {visibleLanes.map((lane) => (
                      <button
                        key={lane.id}
                        type="button"
                        className="prism-lane-row"
                        data-selected={selectedLane?.id === lane.id}
                        onClick={() => inspectLane(lane.id, false)}
                      >
                        <div className="prism-row-top">
                          <strong>{lane.label}</strong>
                          <span className="prism-state-tag" data-state={lane.state}>
                            {formatLaneStateLabel(lane.state)}
                          </span>
                        </div>
                        <small>
                          {lane.kind} · {lane.runtime} · {lane.groupLabel}
                        </small>
                      </button>
                    ))}
                    {visibleLanes.length === 0 && (
                      <p className="prism-muted">No lanes match the active filter.</p>
                    )}
                  </div>
                </section>

                <section className="prism-panel" aria-label="Selected lane detail">
                  {selectedLane ? (
                    <>
                      <div className="prism-section-head">
                        <h2>{selectedLane.label}</h2>
                        <span className="prism-state-tag" data-state={selectedLane.state}>
                          {formatLaneStateLabel(selectedLane.state)}
                        </span>
                      </div>
                      {selectedLane.stateReason && (
                        <p className="prism-reason">{selectedLane.stateReason}</p>
                      )}
                      <dl className="prism-meta-grid">
                        <div>
                          <dt>Kind</dt>
                          <dd>{selectedLane.kind}</dd>
                        </div>
                        <div>
                          <dt>Runtime</dt>
                          <dd>{selectedLane.runtime}</dd>
                        </div>
                        <div>
                          <dt>Native state</dt>
                          <dd>{selectedLane.nativeState ?? "Unknown"}</dd>
                        </div>
                        <div>
                          <dt>Group</dt>
                          <dd>{selectedLane.groupLabel}</dd>
                        </div>
                        <div>
                          <dt>Route</dt>
                          <dd>{selectedLane.routeId ?? "Unbound"}</dd>
                        </div>
                        <div>
                          <dt>Session</dt>
                          <dd>{selectedLane.sessionId ?? "None"}</dd>
                        </div>
                      </dl>
                      {selectedLane.taskTitle && (
                        <p className="prism-muted">
                          Linked task: <strong>{selectedLane.taskTitle}</strong>
                        </p>
                      )}
                      <h3 className="prism-subhead">
                        Observed events ({selectedLane.events.length})
                      </h3>
                      {selectedLane.events.length > 0 ? (
                        <ul className="prism-events">
                          {selectedLane.events.map((ev) => (
                            <li key={ev.id}>
                              <time>{formatClock(ev.at)}</time>
                              <strong>{ev.label}</strong> ({ev.kind} · {ev.state})
                              {ev.text ? ` — ${ev.text}` : ""}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="prism-muted">
                          No detailed lane events included in this snapshot.
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="prism-muted">Select a lane to inspect its metadata.</p>
                  )}
                </section>
              </div>

              <section className="prism-panel">
                <div className="prism-section-head">
                  <h2>Native sessions ({dashboard.sessionCount})</h2>
                  <small>Observed turns and paired/open worker spans</small>
                </div>
                {dashboard.sessions.length > 0 ? (
                  <div className="prism-session-grid">
                    {dashboard.sessions.map((session) => (
                      <article key={session.id} className="prism-card">
                        <div className="prism-row-top">
                          <strong>{session.nativeSessionId}</strong>
                          <span className="prism-pill-sm">{session.runtime}</span>
                        </div>
                        <small className="prism-muted">
                          State: {session.state} · Route: {session.routeId ?? "Unbound"} ·
                          Turns: {session.observedTurnCount ?? "Unknown"}
                        </small>
                        {session.spans.length > 0 && (
                          <ul className="prism-span-list">
                            {session.spans.map((span, idx) => (
                              <li key={`${session.id}-span-${idx}`}>
                                {span.label ?? "Worker"}: turn {span.startTurn}
                                {span.endTurn !== null ? ` → ${span.endTurn}` : " → open"} (
                                {span.evidence})
                              </li>
                            ))}
                          </ul>
                        )}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="prism-muted">No session cards recorded in this snapshot.</p>
                )}
              </section>
            </section>
          )}

          {tab === "tasks" && (
            <section className="prism-stack" aria-label="Tasks, providers, and observations">
              <section className="prism-panel">
                <div className="prism-section-head">
                  <h2>Tasks ({dashboard.tasks.length})</h2>
                  <small>Read-only task state from snapshot</small>
                </div>
                {dashboard.tasks.length > 0 ? (
                  <div className="prism-table-wrap">
                    <table className="prism-table">
                      <thead>
                        <tr>
                          <th>Title</th>
                          <th>State</th>
                          <th>Provider</th>
                          <th>Paths</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dashboard.tasks.map((task) => (
                          <tr key={task.id}>
                            <td>{task.title}</td>
                            <td>{task.state}</td>
                            <td>{task.provider ?? "Unassigned"}</td>
                            <td>{task.paths.length > 0 ? task.paths.join(", ") : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="prism-muted">
                    No task list included in this snapshot variant ({dashboard.source.variant}).
                  </p>
                )}
              </section>

              <section className="prism-panel">
                <div className="prism-section-head">
                  <h2>Providers &amp; quotas ({dashboard.providers.length})</h2>
                  <small>Unverified quotas stay Unknown</small>
                </div>
                {dashboard.providers.length > 0 ? (
                  <div className="prism-provider-grid">
                    {dashboard.providers.map((prov, index) => (
                      <article
                        key={`${prov.provider}-${prov.routeId ?? index}`}
                        className="prism-card"
                      >
                        <div className="prism-row-top">
                          <strong>{prov.provider}</strong>
                          <span className="prism-pill-sm">{prov.state}</span>
                        </div>
                        <small className="prism-muted">
                          Availability: {prov.availability} · Identity:{" "}
                          {prov.identityVerified === true
                            ? "Verified"
                            : prov.identityVerified === false
                              ? "Unverified"
                              : "Unknown"}
                        </small>
                        {prov.windows.length > 0 ? (
                          <ul className="prism-span-list">
                            {prov.windows.map((w) => (
                              <li key={`${prov.provider}-${w.windowId}`}>
                                {w.windowId}:{" "}
                                {w.remaining !== null && w.limit !== null
                                  ? `${w.remaining}/${w.limit}${w.unit === "percent" ? "%" : w.unit ? ` ${w.unit}` : ""}`
                                  : "Unknown"}
                                {w.confidence ? ` (${w.confidence})` : ""}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="prism-muted">Quota: Unknown</p>
                        )}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="prism-muted">
                    No provider records included in this snapshot variant.
                  </p>
                )}
              </section>

              <section className="prism-panel">
                <div className="prism-section-head">
                  <h2>Recent observations ({dashboard.observations.length})</h2>
                  <small>
                    Cursor msg:{dashboard.nextCursor.message} / ev:
                    {dashboard.nextCursor.event}
                    {dashboard.hasOlderObservations ? " · older omitted" : ""}
                  </small>
                </div>
                {dashboard.observations.length > 0 ? (
                  <ul className="prism-events">
                    {dashboard.observations.map((obs) => (
                      <li key={`${obs.id}-${obs.cursorKind}-${obs.cursorValue ?? 0}`}>
                        <time>{formatClock(obs.at)}</time>
                        <strong>{obs.label}</strong> ({obs.kind} · {obs.state})
                        {obs.text ? ` — ${obs.text}` : ""}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="prism-muted">No observations in this snapshot.</p>
                )}
              </section>
            </section>
          )}

          <footer className="prism-footer">
            Read-only BB plugin · No privileged operations, no live Prism mutations, no
            agent execution.
          </footer>
        </>
      )}
    </main>
  );
}

export default definePluginApp((app) => {
  app.slots.navPanel({
    id: "prism-status",
    path: "prism-status",
    title: "Prism Status",
    icon: "LayoutGrid",
    component: () => <PrismDashboard />,
  });
});
