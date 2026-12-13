export type PrismRuntimeKind = "codex" | "claude" | "antigravity" | "unknown";

export type PrismLaneState =
  | "waiting_on_approval"
  | "blocked"
  | "failed"
  | "stale"
  | "running"
  | "native_done_awaiting_review"
  | "queued"
  | "accepted"
  | "integrated"
  | "unknown";

export type PrismSnapshotVariant =
  | "runtime_snapshot"
  | "panel_snapshot"
  | "project_snapshot";

export type DashboardDataMode = "synthetic" | "snapshot-file";

export type LaneFilter = "all" | "running" | "attention" | "review" | "accepted";

export interface PrismLaneEvent {
  id: string;
  kind: string;
  label: string;
  text: string;
  state: string;
  at: number | null;
  sourceId: string | null;
  nativeItemId: string | null;
  turnId: string | null;
}

export interface PrismLaneView {
  id: string;
  kind: "worker" | "task";
  runtime: PrismRuntimeKind;
  label: string;
  state: PrismLaneState;
  stateReason: string | null;
  nativeState: string | null;
  sessionId: string | null;
  childId: string | null;
  streamId: string | null;
  groupId: string;
  groupLabel: string;
  taskId: string | null;
  taskTitle: string | null;
  routeId: string | null;
  lastObservedAt: number | null;
  sourceIds: string[];
  events: PrismLaneEvent[];
}

export interface PrismActivityBucket {
  at: number;
  events: number;
  accepted: number;
}

export interface PrismGroupActivity {
  id: string;
  label: string;
  buckets: PrismActivityBucket[];
}

export interface PrismSpanView {
  evidence: "paired" | "open" | "terminal_unplaced";
  startTurn: number;
  endTurn: number | null;
  startedAt: number | null;
  endedAt: number | null;
  label?: string;
}

export interface PrismSessionCard {
  id: string;
  nativeSessionId: string;
  runtime: PrismRuntimeKind;
  routeId: string | null;
  state: string;
  lastObservedAt: number | null;
  observedTurnCount: number | null;
  sourceIds: string[];
  laneCount: number;
  hiddenLaneCount: number;
  spans: PrismSpanView[];
  commands: PrismSpanView[];
}

export interface PrismTaskView {
  id: string;
  title: string;
  state: string;
  provider: string | null;
  model: string | null;
  streamId: string | null;
  paths: string[];
  criteriaCount: number;
}

export interface PrismProviderWindow {
  windowId: string;
  kind: string;
  modelScope: string | null;
  remaining: number | null;
  limit: number | null;
  unit: string | null;
  resetAt: number | null;
  confidence: string | null;
}

export interface PrismProviderView {
  provider: PrismRuntimeKind;
  routeId: string | null;
  state: string;
  availability: string;
  identityVerified: boolean | null;
  accountPoolId: string | null;
  checkedAt: number | null;
  source: string | null;
  windows: PrismProviderWindow[];
}

export interface PrismObservationView {
  id: string;
  kind: string;
  label: string;
  text: string;
  state: string;
  sessionId: string | null;
  turnId: string | null;
  at: number | null;
  cursorKind: "message" | "event" | "unknown";
  cursorValue: number | null;
}

export interface PrismProjectSummary {
  id: string;
  name: string;
  goal: string | null;
  uri: string | null;
  queuePaused: boolean | null;
  revision: number | null;
}

export interface PrismDashboardSummary {
  totalLanes: number;
  running: number;
  attention: number;
  awaitingReview: number;
  accepted: number;
  queuedOrUnknown: number;
  sessions: number;
  tasks: number;
}

export interface SnapshotSourceInfo {
  mode: DashboardDataMode;
  variant: PrismSnapshotVariant;
  isSynthetic: boolean;
  caption: string;
  sourceLabel: string;
  observedAt: number | null;
  ageSeconds: number | null;
  stale: boolean;
  connectionState: string;
  readOnly: true;
}

export interface PrismDashboardView {
  project: PrismProjectSummary;
  projects: PrismProjectSummary[];
  source: SnapshotSourceInfo;
  summary: PrismDashboardSummary;
  laneCounts: Record<string, number>;
  lanes: PrismLaneView[];
  selectedLaneId: string | null;
  hiddenLaneCount: number;
  unidentifiedWorkerActivityCount: number;
  groupActivity: PrismGroupActivity[];
  sessions: PrismSessionCard[];
  sessionCount: number;
  tasks: PrismTaskView[];
  providers: PrismProviderView[];
  observations: PrismObservationView[];
  hasMoreObservations: boolean;
  hasOlderObservations: boolean;
  nextCursor: { message: number; event: number };
}

export interface DashboardLoadResult {
  ok: true;
  dashboard: PrismDashboardView;
}

export interface DashboardLoadError {
  ok: false;
  code:
    | "INVALID_PATH"
    | "UNSUPPORTED_FILE_TYPE"
    | "FILE_TOO_LARGE"
    | "FILE_READ_FAILED"
    | "INVALID_JSON"
    | "INVALID_SNAPSHOT"
    | "PROJECT_NOT_FOUND";
  error: string;
  mode: DashboardDataMode;
}

export type DashboardResponse = DashboardLoadResult | DashboardLoadError;
