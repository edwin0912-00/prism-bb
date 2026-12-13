import test from "node:test";
import assert from "node:assert/strict";
import {
  detectSnapshotVariant,
  filterLanes,
  formatLaneStateLabel,
  formatRelativeAge,
  normalizePrismSnapshot,
  stripSensitiveFields,
} from "../src/adapter.ts";
import { SYNTHETIC_FIXTURES } from "../src/fixtures.ts";

test("detectSnapshotVariant identifies all three supported Prism schemas", () => {
  assert.equal(
    detectSnapshotVariant({
      project_id: "proj-1",
      lane_overview: [],
      sessions: [],
    }),
    "runtime_snapshot",
  );
  assert.equal(
    detectSnapshotVariant({
      project: { id: "proj-1", name: "Demo" },
      runtime: { project_id: "proj-1", lane_overview: [], sessions: [] },
    }),
    "panel_snapshot",
  );
  assert.equal(
    detectSnapshotVariant({
      ref: { product_id: "prism", object_type: "project", object_id: "proj-1" },
      data: { project: { id: "proj-1", name: "Demo" }, tasks: [] },
    }),
    "project_snapshot",
  );
  assert.equal(detectSnapshotVariant({ unrelated: true }), null);
});

test("normalizePrismSnapshot parses real prism_runtime_view runtime_snapshot shape", () => {
  const raw = {
    project_id: "11111111-1111-4111-8111-111111111111",
    project_name: "Runtime Sample",
    observed_at: 1765641600,
    hidden_lane_count: 3,
    unidentified_worker_activity_count: 2,
    session_count: 1,
    has_more: true,
    has_older: false,
    next_cursor: { message: 18, event: 7 },
    lane_counts: { running: 1, blocked: 1, accepted: 1 },
    lane_overview: [
      {
        id: "attempt:a1",
        kind: "task",
        runtime: "codex",
        label: "Accepted task",
        state: "accepted",
        state_reason: null,
        native_state: "completed",
        session_id: "sess-1",
        child_id: null,
        stream_id: "s1",
        group_id: "s1",
        group_label: "Core",
        task_id: "t1",
        task_title: "Accepted task",
        route_id: "codex-route",
        last_observed_at: 1765641500,
        source_ids: ["src-1"],
      },
      {
        id: "worker:w1",
        kind: "worker",
        runtime: "claude",
        label: "Blocked worker",
        state: "blocked",
        state_reason: "Waiting on test fixture",
        native_state: "blocked",
        session_id: "sess-1",
        child_id: "child-1",
        stream_id: "s1",
        group_id: "s1",
        group_label: "Core",
        task_id: null,
        task_title: null,
        route_id: "claude-route",
        last_observed_at: 1765641550,
        source_ids: ["src-1"],
      },
      {
        id: "worker:w2",
        kind: "worker",
        runtime: "codex",
        label: "Running worker",
        state: "running",
        state_reason: null,
        native_state: "running",
        session_id: "sess-1",
        child_id: "child-2",
        stream_id: "s1",
        group_id: "s1",
        group_label: "Core",
        task_id: null,
        task_title: null,
        route_id: "codex-route",
        last_observed_at: 1765641590,
        source_ids: ["src-1"],
      },
    ],
    selected_lane: {
      id: "worker:w1",
      events: [
        {
          id: "ev-1",
          kind: "tool",
          label: "exec",
          text: "Ran check",
          state: "completed",
          at: 1765641540,
          source_id: "src-1",
          native_item_id: "item-1",
          turn_id: "turn-2",
        },
      ],
    },
    group_activity: [
      {
        id: "s1",
        label: "Core",
        buckets: [{ at: 1765641300, events: 5, accepted: 1 }],
      },
    ],
    sessions: [
      {
        id: "bound:b1",
        native_session_id: "sess-1",
        source_ids: ["src-1"],
        runtime: "codex",
        route_id: "codex-route",
        state: "running",
        last_observed_at: 1765641590,
        observed_turn_count: 3,
        lanes: [
          {
            id: "worker:child-2",
            kind: "worker",
            label: "Running worker",
            state: "running",
            spans: [
              {
                evidence: "paired",
                start_turn: 1,
                end_turn: 2,
                started_at: 1765641200,
                ended_at: 1765641400,
              },
            ],
          },
        ],
        hidden_lane_count: 0,
        commands: [],
      },
    ],
    observations: [
      {
        project_id: "11111111-1111-4111-8111-111111111111",
        id: "obs-1",
        kind: "assistant",
        label: "Running worker",
        text: "Step done",
        state: "running",
        session_id: "sess-1",
        turn_id: "turn-3",
        at: 1765641590,
        cursor: { message: 18 },
      },
    ],
  };

  const view = normalizePrismSnapshot(raw, {
    mode: "snapshot-file",
    sourceLabel: "sample.json",
    nowSeconds: 1765641660,
    staleAfterSeconds: 900,
  });

  assert.equal(view.source.variant, "runtime_snapshot");
  assert.equal(view.source.readOnly, true);
  assert.equal(view.source.stale, false);
  assert.equal(view.source.ageSeconds, 60);
  // Attention sorts ahead of running, which sorts ahead of accepted.
  assert.deepEqual(
    view.lanes.map((lane) => lane.id),
    ["worker:w1", "worker:w2", "attempt:a1"],
  );
  assert.equal(view.selectedLaneId, "worker:w1");
  assert.equal(view.lanes[0].events.length, 1);
  assert.equal(view.summary.attention, 1);
  assert.equal(view.summary.running, 1);
  assert.equal(view.summary.accepted, 1);
  assert.equal(view.sessions[0].spans[0].evidence, "paired");
  assert.equal(view.hiddenLaneCount, 3);
  assert.equal(view.unidentifiedWorkerActivityCount, 2);
  assert.equal(view.hasMoreObservations, true);
  assert.deepEqual(view.nextCursor, { message: 18, event: 7 });
});

test("normalizePrismSnapshot parses project_snapshot envelope and preserves unknown quotas", () => {
  const projectSnapshot = {
    ref: {
      product_id: "prism",
      object_type: "project",
      object_id: "a46ce168-7e27-49c1-bc38-803edb86c5ec",
    },
    revision: 7,
    connection_state: "current",
    observed_at: 1765640000,
    data: {
      is_fixture: true,
      project: {
        id: "a46ce168-7e27-49c1-bc38-803edb86c5ec",
        name: "Orchid + Prism",
        goal: "Shared shell with read-only status",
        uri: "prism://project/a46ce168-7e27-49c1-bc38-803edb86c5ec",
        queue_paused: false,
        revision: 7,
      },
      projects: [],
      tasks: [
        { id: "t1", title: "Queued item", state: "queued", paths: ["ui/"], criteria: ["c1"] },
        { id: "t2", title: "Running item", state: "running", paths: [], criteria: [] },
        { id: "t3", title: "Review item", state: "awaiting_review", paths: [], criteria: [] },
      ],
      providers: [
        {
          provider: "antigravity",
          state: "unknown",
          availability: "unknown",
          identity_verified: null,
          account_pool_id: "should-not-appear-when-unverified",
          checked_at: null,
          windows: [],
        },
      ],
    },
  };

  const view = normalizePrismSnapshot(projectSnapshot, {
    mode: "snapshot-file",
    sourceLabel: "prism-snapshot-fixture.json",
    nowSeconds: 1765641600,
    staleAfterSeconds: 300,
  });

  assert.equal(view.source.variant, "project_snapshot");
  assert.equal(view.source.isSynthetic, true);
  assert.equal(view.tasks.length, 3);
  assert.equal(view.lanes.length, 3);
  assert.equal(view.summary.running, 1);
  assert.equal(view.summary.awaitingReview, 1);
  assert.equal(view.summary.queuedOrUnknown, 1);
  // Unverified identity must never surface account_pool_id.
  assert.equal(view.providers[0].accountPoolId, null);
  assert.equal(view.providers[0].windows.length, 0);
});

test("stripSensitiveFields removes credential keys while keeping Prism hashes", () => {
  const cleaned = stripSensitiveFields({
    access_token: "secret-1",
    authorization: "Bearer xyz",
    api_key: "key-123",
    nested: {
      cookie: "sid=1",
      client_secret: "shh",
      packet_hash: "abc123",
      account_id_hash: "def456",
    },
  });

  assert.deepEqual(cleaned, {
    nested: {
      packet_hash: "abc123",
      account_id_hash: "def456",
    },
  });
});

test("normalizePrismSnapshot fails closed on unsupported payloads", () => {
  assert.throws(
    () =>
      normalizePrismSnapshot(
        { hello: "world" },
        { mode: "snapshot-file", sourceLabel: "bad.json" },
      ),
    /Unsupported Prism snapshot schema/,
  );
});

test("filterLanes, formatRelativeAge, and formatLaneStateLabel work on synthetic fixtures", () => {
  const view = normalizePrismSnapshot(SYNTHETIC_FIXTURES[0].payload, {
    mode: "synthetic",
    sourceLabel: "fixture:101",
  });
  assert.equal(filterLanes(view.lanes, "running", "").length, 2);
  assert.equal(filterLanes(view.lanes, "attention", "").length, 2);
  assert.equal(filterLanes(view.lanes, "review", "").length, 1);
  assert.equal(filterLanes(view.lanes, "accepted", "").length, 1);
  assert.equal(filterLanes(view.lanes, "all", "claude").length, 2);

  assert.equal(formatRelativeAge(null), "Unknown age");
  assert.equal(formatRelativeAge(45), "45s ago");
  assert.equal(formatRelativeAge(125), "2m ago");
  assert.equal(formatLaneStateLabel("native_done_awaiting_review"), "Awaiting review");
});
