import type {
  DashboardDataMode,
  LaneFilter,
  PrismActivityBucket,
  PrismDashboardSummary,
  PrismDashboardView,
  PrismGroupActivity,
  PrismLaneEvent,
  PrismLaneState,
  PrismLaneView,
  PrismObservationView,
  PrismProjectSummary,
  PrismProviderView,
  PrismProviderWindow,
  PrismRuntimeKind,
  PrismSessionCard,
  PrismSnapshotVariant,
  PrismSpanView,
  PrismTaskView,
} from "./types.ts";

const SECRET_PARTS = [
  "token",
  "secret",
  "password",
  "authorization",
  "cookie",
  "api_key",
  "apikey",
  "credential",
] as const;

const KNOWN_RUNTIMES = new Set<PrismRuntimeKind>([
  "codex",
  "claude",
  "antigravity",
  "unknown",
]);

const KNOWN_STATES = new Set<PrismLaneState>([
  "waiting_on_approval",
  "blocked",
  "failed",
  "stale",
  "running",
  "native_done_awaiting_review",
  "queued",
  "accepted",
  "integrated",
  "unknown",
]);

const STATE_PRIORITY: Record<PrismLaneState, number> = {
  waiting_on_approval: 0,
  blocked: 0,
  failed: 0,
  stale: 0,
  running: 1,
  native_done_awaiting_review: 2,
  unknown: 3,
  queued: 4,
  accepted: 5,
  integrated: 5,
};

const ATTENTION_STATES = new Set<PrismLaneState>([
  "waiting_on_approval",
  "blocked",
  "failed",
  "stale",
]);

const MAX_LANES = 200;
const MAX_SESSIONS = 48;
const MAX_OBSERVATIONS = 120;
const MAX_TEXT = 400;

type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSecretKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SECRET_PARTS.some(
    (part) =>
      lower === part ||
      lower.startsWith(`${part}_`) ||
      lower.endsWith(`_${part}`) ||
      lower.includes(`${part}hash`) === false && lower.includes(`_${part}_`),
  );
}

/** Recursively removes credential-shaped keys before normalization, matching Prism's route sanitizer. */
export function stripSensitiveFields(value: unknown, depth = 0): unknown {
  if (depth > 16) return null;
  if (Array.isArray(value)) {
    return value.map((item) => stripSensitiveFields(item, depth + 1));
  }
  if (isRecord(value)) {
    const out: JsonObject = {};
    for (const [key, entry] of Object.entries(value)) {
      if (isSecretKey(key)) continue;
      out[key] = stripSensitiveFields(entry, depth + 1);
    }
    return out;
  }
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
  ) {
    return value;
  }
  return null;
}

function asString(value: unknown, maxLen = MAX_TEXT): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\0/g, "").trim();
  if (!trimmed) return null;
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asNonNegInt(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

function asBoolOrNull(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

function asStringList(value: unknown, maxItems = 40, maxLen = 160): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const text = asString(item, maxLen);
    if (text) out.push(text);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizeRuntime(value: unknown): PrismRuntimeKind {
  const raw = asString(value, 32)?.toLowerCase() ?? "unknown";
  return KNOWN_RUNTIMES.has(raw as PrismRuntimeKind)
    ? (raw as PrismRuntimeKind)
    : "unknown";
}

function normalizeLaneState(value: unknown): PrismLaneState {
  const raw = asString(value, 64)?.toLowerCase() ?? "unknown";
  if (raw === "awaiting_review" || raw === "completed") {
    return "native_done_awaiting_review";
  }
  if (raw === "dispatching") return "running";
  if (raw === "needs_reconcile") return "blocked";
  return KNOWN_STATES.has(raw as PrismLaneState)
    ? (raw as PrismLaneState)
    : "unknown";
}

function normalizeLaneEvent(raw: unknown): PrismLaneEvent | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id, 128);
  if (!id) return null;
  return {
    id,
    kind: asString(raw.kind, 32) ?? "status",
    label: asString(raw.label, 80) ?? "Event",
    text: asString(raw.text, 240) ?? "",
    state: asString(raw.state, 64) ?? "unknown",
    at: asNumber(raw.at),
    sourceId: asString(raw.source_id, 128),
    nativeItemId: asString(raw.native_item_id, 128),
    turnId: asString(raw.turn_id, 128),
  };
}

function normalizeLane(
  raw: unknown,
  eventsByLaneId: Map<string, PrismLaneEvent[]>,
): PrismLaneView | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id, 160);
  if (!id) return null;
  const kind = raw.kind === "task" ? "task" : "worker";
  const inlineEvents = Array.isArray(raw.events)
    ? raw.events
        .map(normalizeLaneEvent)
        .filter((item): item is PrismLaneEvent => item !== null)
    : [];
  const attached = eventsByLaneId.get(id) ?? [];
  return {
    id,
    kind,
    runtime: normalizeRuntime(raw.runtime),
    label: asString(raw.label, 120) ?? id,
    state: normalizeLaneState(raw.state),
    stateReason: asString(raw.state_reason, 240),
    nativeState: asString(raw.native_state, 64),
    sessionId: asString(raw.session_id, 160),
    childId: asString(raw.child_id, 160),
    streamId: asString(raw.stream_id, 128),
    groupId: asString(raw.group_id, 128) ?? "main",
    groupLabel: asString(raw.group_label, 80) ?? "Main stream",
    taskId: asString(raw.task_id, 128),
    taskTitle: asString(raw.task_title, 160),
    routeId: asString(raw.route_id, 128),
    lastObservedAt: asNumber(raw.last_observed_at),
    sourceIds: asStringList(raw.source_ids, 20, 128),
    events: inlineEvents.length > 0 ? inlineEvents : attached,
  };
}

function normalizeGroupActivity(raw: unknown): PrismGroupActivity[] {
  if (!Array.isArray(raw)) return [];
  const groups: PrismGroupActivity[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = asString(item.id, 128);
    if (!id) continue;
    const buckets: PrismActivityBucket[] = [];
    if (Array.isArray(item.buckets)) {
      for (const b of item.buckets) {
        if (!isRecord(b)) continue;
        const at = asNumber(b.at);
        if (at === null) continue;
        buckets.push({
          at,
          events: asNonNegInt(b.events),
          accepted: asNonNegInt(b.accepted),
        });
      }
    }
    buckets.sort((a, b) => a.at - b.at);
    groups.push({
      id,
      label: asString(item.label, 80) ?? id,
      buckets: buckets.slice(-12),
    });
    if (groups.length >= 8) break;
  }
  return groups;
}

function normalizeSpan(raw: unknown): PrismSpanView | null {
  if (!isRecord(raw)) return null;
  const startTurn = asNumber(raw.start_turn);
  if (startTurn === null || startTurn < 0) return null;
  const evidenceRaw = asString(raw.evidence, 32);
  const evidence: PrismSpanView["evidence"] =
    evidenceRaw === "paired" || evidenceRaw === "terminal_unplaced"
      ? evidenceRaw
      : "open";
  return {
    evidence,
    startTurn,
    endTurn: asNumber(raw.end_turn),
    startedAt: asNumber(raw.started_at),
    endedAt: asNumber(raw.ended_at),
    label: asString(raw.label, 80) ?? undefined,
  };
}

function normalizeSessions(raw: unknown): PrismSessionCard[] {
  if (!Array.isArray(raw)) return [];
  const sessions: PrismSessionCard[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = asString(item.id, 160);
    const nativeSessionId = asString(item.native_session_id, 160);
    if (!id || !nativeSessionId) continue;

    const spans: PrismSpanView[] = [];
    const rawLanes = Array.isArray(item.lanes) ? item.lanes : [];
    for (const lane of rawLanes) {
      if (!isRecord(lane) || !Array.isArray(lane.spans)) continue;
      const laneLabel = asString(lane.label, 64) ?? undefined;
      for (const rawSpan of lane.spans) {
        const span = normalizeSpan(rawSpan);
        if (span) {
          spans.push({ ...span, label: span.label ?? laneLabel });
        }
      }
    }

    const commands: PrismSpanView[] = Array.isArray(item.commands)
      ? item.commands
          .map(normalizeSpan)
          .filter((span): span is PrismSpanView => span !== null)
      : [];

    sessions.push({
      id,
      nativeSessionId,
      runtime: normalizeRuntime(item.runtime),
      routeId: asString(item.route_id, 128),
      state: asString(item.state, 64) ?? "unknown",
      lastObservedAt: asNumber(item.last_observed_at),
      observedTurnCount: asNumber(item.observed_turn_count),
      sourceIds: asStringList(item.source_ids, 20, 128),
      laneCount: rawLanes.length,
      hiddenLaneCount: asNonNegInt(item.hidden_lane_count),
      spans: spans.slice(0, 16),
      commands: commands.slice(0, 12),
    });
    if (sessions.length >= MAX_SESSIONS) break;
  }
  return sessions;
}

function normalizeTasks(raw: unknown): PrismTaskView[] {
  if (!Array.isArray(raw)) return [];
  const tasks: PrismTaskView[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = asString(item.id, 128);
    if (!id) continue;
    const criteria = Array.isArray(item.criteria) ? item.criteria : [];
    tasks.push({
      id,
      title: asString(item.title, 180) ?? "Untitled task",
      state: asString(item.state, 64) ?? "unknown",
      provider: asString(item.provider, 32),
      model: asString(item.model, 80),
      streamId: asString(item.stream_id, 128),
      paths: asStringList(item.paths, 12, 160),
      criteriaCount: criteria.length,
    });
    if (tasks.length >= 100) break;
  }
  return tasks;
}

function normalizeProviders(raw: unknown): PrismProviderView[] {
  if (!Array.isArray(raw)) return [];
  const providers: PrismProviderView[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const windows: PrismProviderWindow[] = [];
    if (Array.isArray(item.windows)) {
      for (const w of item.windows) {
        if (!isRecord(w)) continue;
        windows.push({
          windowId: asString(w.window_id, 64) ?? "window",
          kind: asString(w.kind, 48) ?? "usage",
          modelScope: asString(w.model_scope, 64),
          remaining: asNumber(w.remaining),
          limit: asNumber(w.limit),
          unit: asString(w.unit, 32),
          resetAt: asNumber(w.reset_at),
          confidence: asString(w.confidence, 32),
        });
        if (windows.length >= 8) break;
      }
    }
    providers.push({
      provider: normalizeRuntime(item.provider),
      routeId: asString(item.route_id, 128),
      state: asString(item.state, 64) ?? "unknown",
      availability: asString(item.availability, 64) ?? "unknown",
      identityVerified: asBoolOrNull(item.identity_verified),
      accountPoolId:
        item.identity_verified === true
          ? asString(item.account_pool_id, 120)
          : null,
      checkedAt: asNumber(item.checked_at),
      source: asString(item.source, 120),
      windows,
    });
    if (providers.length >= 30) break;
  }
  return providers;
}

function normalizeObservations(raw: unknown): PrismObservationView[] {
  if (!Array.isArray(raw)) return [];
  const observations: PrismObservationView[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = asString(item.id, 128);
    if (!id) continue;
    const cursor = isRecord(item.cursor) ? item.cursor : null;
    const hasMessage = cursor && typeof cursor.message === "number";
    const hasEvent = cursor && typeof cursor.event === "number";
    observations.push({
      id,
      kind: asString(item.kind, 32) ?? "status",
      label: asString(item.label, 80) ?? "Observation",
      text: asString(item.text, 320) ?? "",
      state: asString(item.state, 64) ?? "unknown",
      sessionId: asString(item.session_id, 128),
      turnId: asString(item.turn_id, 128),
      at: asNumber(item.at),
      cursorKind: hasMessage ? "message" : hasEvent ? "event" : "unknown",
      cursorValue: hasMessage
        ? asNumber(cursor.message)
        : hasEvent
          ? asNumber(cursor.event)
          : null,
    });
    if (observations.length >= MAX_OBSERVATIONS) break;
  }
  return observations;
}

function normalizeProjectSummary(raw: unknown): PrismProjectSummary | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id, 128);
  if (!id) return null;
  return {
    id,
    name: asString(raw.name, 120) ?? "Untitled project",
    goal: asString(raw.goal, 240),
    uri: asString(raw.uri, 180),
    queuePaused: asBoolOrNull(raw.queue_paused),
    revision: asNumber(raw.revision),
  };
}

export function detectSnapshotVariant(raw: unknown): PrismSnapshotVariant | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.project_id === "string" &&
    Array.isArray(raw.lane_overview) &&
    Array.isArray(raw.sessions)
  ) {
    return "runtime_snapshot";
  }
  if (
    isRecord(raw.ref) &&
    raw.ref.product_id === "prism" &&
    isRecord(raw.data) &&
    isRecord(raw.data.project)
  ) {
    return "project_snapshot";
  }
  if (isRecord(raw.project) && (isRecord(raw.runtime) || Array.isArray(raw.tasks))) {
    return "panel_snapshot";
  }
  return null;
}

export function computeSummary(
  lanes: PrismLaneView[],
  sessionsCount: number,
  tasksCount: number,
): PrismDashboardSummary {
  let running = 0;
  let attention = 0;
  let awaitingReview = 0;
  let accepted = 0;
  let queuedOrUnknown = 0;

  for (const lane of lanes) {
    if (lane.state === "running") running += 1;
    else if (ATTENTION_STATES.has(lane.state)) attention += 1;
    else if (lane.state === "native_done_awaiting_review") awaitingReview += 1;
    else if (lane.state === "accepted" || lane.state === "integrated") accepted += 1;
    else queuedOrUnknown += 1;
  }

  return {
    totalLanes: lanes.length,
    running,
    attention,
    awaitingReview,
    accepted,
    queuedOrUnknown,
    sessions: sessionsCount,
    tasks: tasksCount,
  };
}

export interface NormalizeOptions {
  mode: DashboardDataMode;
  sourceLabel: string;
  nowSeconds?: number;
  staleAfterSeconds?: number;
  selectedLaneId?: string | null;
  isSyntheticOverride?: boolean;
  captionOverride?: string;
}

/**
 * Validates and normalizes any supported read-only Prism snapshot payload:
 * - `prism_runtime_snapshot` (from `prism_runtime_view.py`)
 * - `prism_panel` composite payload (from `orchid_mcp.py`)
 * - Orchid + Prism project snapshot fixture (`prism-snapshot-fixture.json`)
 */
export function normalizePrismSnapshot(
  input: unknown,
  options: NormalizeOptions,
): PrismDashboardView {
  const sanitized = stripSensitiveFields(input);
  const variant = detectSnapshotVariant(sanitized);
  if (!variant || !isRecord(sanitized)) {
    throw new Error(
      "Unsupported Prism snapshot schema. Expected runtime_snapshot, panel_snapshot, or project_snapshot JSON.",
    );
  }

  const nowSeconds = options.nowSeconds ?? Date.now() / 1000;
  const staleAfter = Math.max(30, options.staleAfterSeconds ?? 900);

  let runtimeObj: JsonObject | null = null;
  let project: PrismProjectSummary;
  let projects: PrismProjectSummary[] = [];
  let tasks: PrismTaskView[] = [];
  let providers: PrismProviderView[] = [];
  let observedAt: number | null = null;
  let connectionState = "snapshot";
  let payloadSynthetic = false;

  if (variant === "runtime_snapshot") {
    runtimeObj = sanitized;
    const projectId = asString(sanitized.project_id, 128);
    if (!projectId) {
      throw new Error("Prism runtime_snapshot missing project_id.");
    }
    project = {
      id: projectId,
      name: asString(sanitized.project_name, 120) ?? projectId,
      goal: null,
      uri: `prism://project/${projectId}`,
      queuePaused: null,
      revision: null,
    };
    projects = [project];
    observedAt = asNumber(sanitized.observed_at);
    payloadSynthetic = sanitized.is_fixture === true;
  } else if (variant === "panel_snapshot") {
    const parsedProject = normalizeProjectSummary(sanitized.project);
    if (!parsedProject) {
      throw new Error("Prism panel_snapshot missing valid project record.");
    }
    project = {
      ...parsedProject,
      revision: parsedProject.revision ?? asNumber(sanitized.revision),
    };
    projects = Array.isArray(sanitized.projects)
      ? sanitized.projects
          .map(normalizeProjectSummary)
          .filter((item): item is PrismProjectSummary => item !== null)
      : [project];
    if (!projects.some((item) => item.id === project.id)) {
      projects.unshift(project);
    }
    tasks = normalizeTasks(sanitized.tasks);
    providers = normalizeProviders(sanitized.providers);
    runtimeObj = isRecord(sanitized.runtime) ? sanitized.runtime : null;
    observedAt =
      asNumber(sanitized.observed_at) ??
      (runtimeObj ? asNumber(runtimeObj.observed_at) : null);
    connectionState = asString(sanitized.connection_state, 40) ?? "snapshot";
    payloadSynthetic =
      sanitized.is_fixture === true || runtimeObj?.is_fixture === true;
  } else {
    // project_snapshot envelope (docs/implementation/prism-snapshot-fixture.json)
    const data = sanitized.data as JsonObject;
    const parsedProject = normalizeProjectSummary(data.project);
    if (!parsedProject) {
      throw new Error("Prism project_snapshot missing valid data.project record.");
    }
    project = {
      ...parsedProject,
      revision: parsedProject.revision ?? asNumber(sanitized.revision),
    };
    projects = Array.isArray(data.projects)
      ? data.projects
          .map(normalizeProjectSummary)
          .filter((item): item is PrismProjectSummary => item !== null)
      : [project];
    tasks = normalizeTasks(data.tasks);
    providers = normalizeProviders(data.providers);
    runtimeObj = isRecord(data.runtime) ? data.runtime : null;
    observedAt = asNumber(sanitized.observed_at);
    connectionState = asString(sanitized.connection_state, 40) ?? "snapshot";
    payloadSynthetic = data.is_fixture === true || sanitized.is_fixture === true;
  }

  const eventsByLaneId = new Map<string, PrismLaneEvent[]>();
  const selectedFromPayload =
    runtimeObj && isRecord(runtimeObj.selected_lane)
      ? runtimeObj.selected_lane
      : null;
  if (selectedFromPayload) {
    const selId = asString(selectedFromPayload.id, 160);
    if (selId && Array.isArray(selectedFromPayload.events)) {
      eventsByLaneId.set(
        selId,
        selectedFromPayload.events
          .map(normalizeLaneEvent)
          .filter((ev): ev is PrismLaneEvent => ev !== null),
      );
    }
  }

  let lanes: PrismLaneView[] = [];
  if (runtimeObj && Array.isArray(runtimeObj.lane_overview)) {
    for (const rawLane of runtimeObj.lane_overview) {
      const lane = normalizeLane(rawLane, eventsByLaneId);
      if (lane) lanes.push(lane);
      if (lanes.length >= MAX_LANES) break;
    }
  } else if (tasks.length > 0) {
    // Project snapshots without a runtime block still project read-only task lanes honestly.
    lanes = tasks.map((task) => ({
      id: `task:${task.id}`,
      kind: "task",
      runtime: normalizeRuntime(task.provider),
      label: task.title,
      state: normalizeLaneState(task.state),
      stateReason: null,
      nativeState: task.state,
      sessionId: null,
      childId: null,
      streamId: task.streamId,
      groupId: task.streamId ?? "main",
      groupLabel: task.streamId ?? "Main stream",
      taskId: task.id,
      taskTitle: task.title,
      routeId: null,
      lastObservedAt: observedAt,
      sourceIds: [],
      events: [],
    }));
  }

  lanes.sort(
    (a, b) =>
      STATE_PRIORITY[a.state] - STATE_PRIORITY[b.state] ||
      (b.lastObservedAt ?? 0) - (a.lastObservedAt ?? 0) ||
      a.id.localeCompare(b.id),
  );

  const laneCounts: Record<string, number> = {};
  for (const lane of lanes) {
    laneCounts[lane.state] = (laneCounts[lane.state] ?? 0) + 1;
  }

  const sessions = runtimeObj ? normalizeSessions(runtimeObj.sessions) : [];
  const sessionCount = runtimeObj
    ? Math.max(sessions.length, asNonNegInt(runtimeObj.session_count))
    : sessions.length;
  const observations = runtimeObj
    ? normalizeObservations(runtimeObj.observations)
    : [];
  const groupActivity = runtimeObj
    ? normalizeGroupActivity(runtimeObj.group_activity)
    : [];

  const nextCursorRaw =
    runtimeObj && isRecord(runtimeObj.next_cursor) ? runtimeObj.next_cursor : null;
  const nextCursor = {
    message: nextCursorRaw ? asNonNegInt(nextCursorRaw.message) : 0,
    event: nextCursorRaw ? asNonNegInt(nextCursorRaw.event) : 0,
  };

  const requestedLane = options.selectedLaneId ?? null;
  const payloadSelectedId = selectedFromPayload
    ? asString(selectedFromPayload.id, 160)
    : null;
  const selectedLaneId =
    (requestedLane && lanes.some((lane) => lane.id === requestedLane)
      ? requestedLane
      : null) ??
    (payloadSelectedId && lanes.some((lane) => lane.id === payloadSelectedId)
      ? payloadSelectedId
      : null) ??
    lanes[0]?.id ??
    null;

  const isSynthetic =
    options.isSyntheticOverride ?? (options.mode === "synthetic" || payloadSynthetic);

  const ageSeconds =
    observedAt !== null && Number.isFinite(nowSeconds)
      ? Math.max(0, Math.floor(nowSeconds - observedAt))
      : null;

  const stale = !isSynthetic && (ageSeconds === null || ageSeconds > staleAfter);

  const caption =
    options.captionOverride ??
    (isSynthetic
      ? "Synthetic fixture data — portable example mode (not connected to live Prism)."
      : `Read-only snapshot file (${options.sourceLabel}) — no live Prism actions or background agents.`);

  return {
    project,
    projects,
    source: {
      mode: options.mode,
      variant,
      isSynthetic,
      caption,
      sourceLabel: options.sourceLabel,
      observedAt,
      ageSeconds,
      stale,
      connectionState: isSynthetic ? "fixture" : connectionState,
      readOnly: true,
    },
    summary: computeSummary(lanes, sessionCount, tasks.length),
    laneCounts,
    lanes,
    selectedLaneId,
    hiddenLaneCount: runtimeObj ? asNonNegInt(runtimeObj.hidden_lane_count) : 0,
    unidentifiedWorkerActivityCount: runtimeObj
      ? asNonNegInt(runtimeObj.unidentified_worker_activity_count)
      : 0,
    groupActivity,
    sessions,
    sessionCount,
    tasks,
    providers,
    observations,
    hasMoreObservations: Boolean(runtimeObj?.has_more),
    hasOlderObservations: Boolean(runtimeObj?.has_older),
    nextCursor,
  };
}

export function filterLanes(
  lanes: PrismLaneView[],
  filter: LaneFilter,
  query: string,
): PrismLaneView[] {
  const needle = query.trim().toLowerCase();
  return lanes.filter((lane) => {
    if (filter === "running" && lane.state !== "running") return false;
    if (filter === "attention" && !ATTENTION_STATES.has(lane.state)) return false;
    if (filter === "review" && lane.state !== "native_done_awaiting_review") {
      return false;
    }
    if (
      filter === "accepted" &&
      lane.state !== "accepted" &&
      lane.state !== "integrated"
    ) {
      return false;
    }
    if (!needle) return true;
    const haystack = [
      lane.label,
      lane.taskTitle ?? "",
      lane.groupLabel,
      lane.runtime,
      lane.routeId ?? "",
      lane.sessionId ?? "",
      lane.stateReason ?? "",
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function formatRelativeAge(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return "Unknown age";
  }
  if (seconds < 60) return `${Math.floor(seconds)}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ${minutes % 60}m ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export function formatLaneStateLabel(state: PrismLaneState): string {
  switch (state) {
    case "running":
      return "Running";
    case "waiting_on_approval":
      return "Waiting approval";
    case "blocked":
      return "Blocked";
    case "failed":
      return "Failed";
    case "stale":
      return "Stale";
    case "native_done_awaiting_review":
      return "Awaiting review";
    case "queued":
      return "Queued";
    case "accepted":
      return "Accepted";
    case "integrated":
      return "Integrated";
    default:
      return "Unknown";
  }
}
