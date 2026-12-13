import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadDashboardSnapshot, MAX_SNAPSHOT_BYTES } from "../src/snapshot-source.ts";
import { SYNTHETIC_FIXTURES } from "../src/fixtures.ts";

test("synthetic mode loads both fixtures with explicit synthetic caption", async () => {
  for (const entry of SYNTHETIC_FIXTURES) {
    const res = await loadDashboardSnapshot(
      { mode: "synthetic" },
      { projectId: entry.id },
    );
    assert.equal(res.ok, true);
    assert.equal(res.dashboard.project.id, entry.id);
    assert.equal(res.dashboard.source.isSynthetic, true);
    assert.equal(res.dashboard.source.readOnly, true);
    assert.match(res.dashboard.source.caption, /Synthetic fixture/i);
    assert.equal(res.dashboard.projects.length, SYNTHETIC_FIXTURES.length);
  }
});

test("synthetic mode rejects unknown project ID cleanly", async () => {
  const res = await loadDashboardSnapshot(
    { mode: "synthetic" },
    { projectId: "00000000-0000-4000-8000-999999999999" },
  );
  assert.equal(res.ok, false);
  assert.equal(res.code, "PROJECT_NOT_FOUND");
});

test("snapshot-file mode reads valid JSON file and flags staleness accurately", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prism-bb-test-"));
  try {
    const file = join(dir, "runtime.json");
    const payload = {
      project_id: "22222222-2222-4222-8222-222222222222",
      project_name: "Exported Runtime",
      observed_at: 1765640000,
      lane_overview: [],
      lane_counts: {},
      hidden_lane_count: 0,
      unidentified_worker_activity_count: 0,
      group_activity: [],
      selected_lane: null,
      sessions: [],
      session_count: 0,
      observations: [],
      next_cursor: { message: 0, event: 0 },
      has_more: false,
      has_older: false,
      access_token: "must-be-stripped",
    };
    await writeFile(file, JSON.stringify(payload), "utf8");

    const res = await loadDashboardSnapshot({
      mode: "snapshot-file",
      snapshotPath: file,
      nowSeconds: 1765642000,
      staleAfterSeconds: 600,
    });
    assert.equal(res.ok, true);
    assert.equal(res.dashboard.project.name, "Exported Runtime");
    assert.equal(res.dashboard.source.mode, "snapshot-file");
    assert.equal(res.dashboard.source.isSynthetic, false);
    assert.equal(res.dashboard.source.stale, true);
    assert.equal(res.dashboard.source.ageSeconds, 2000);
    assert.equal(JSON.stringify(res).includes("must-be-stripped"), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("snapshot-file mode fails closed on relative paths, symlinks, directories, oversize, and bad JSON", async () => {
  const dir = await mkdtemp(join(tmpdir(), "prism-bb-guard-"));
  try {
    const rel = await loadDashboardSnapshot({
      mode: "snapshot-file",
      snapshotPath: "relative/snapshot.json",
    });
    assert.equal(rel.ok, false);
    assert.equal(rel.code, "INVALID_PATH");

    const dirRes = await loadDashboardSnapshot({
      mode: "snapshot-file",
      snapshotPath: dir,
    });
    assert.equal(dirRes.ok, false);
    assert.equal(dirRes.code, "UNSUPPORTED_FILE_TYPE");

    const realFile = join(dir, "real.json");
    const linkFile = join(dir, "link.json");
    await writeFile(realFile, JSON.stringify(SYNTHETIC_FIXTURES[1].payload), "utf8");
    await symlink(realFile, linkFile);

    const symRes = await loadDashboardSnapshot({
      mode: "snapshot-file",
      snapshotPath: linkFile,
    });
    assert.equal(symRes.ok, false);
    assert.equal(symRes.code, "UNSUPPORTED_FILE_TYPE");

    const badJson = join(dir, "broken.json");
    await writeFile(badJson, "{not-valid-json", "utf8");
    const badJsonRes = await loadDashboardSnapshot({
      mode: "snapshot-file",
      snapshotPath: badJson,
    });
    assert.equal(badJsonRes.ok, false);
    assert.equal(badJsonRes.code, "INVALID_JSON");

    const wrongShape = join(dir, "wrong.json");
    await writeFile(wrongShape, JSON.stringify({ ok: true }), "utf8");
    const wrongShapeRes = await loadDashboardSnapshot({
      mode: "snapshot-file",
      snapshotPath: wrongShape,
    });
    assert.equal(wrongShapeRes.ok, false);
    assert.equal(wrongShapeRes.code, "INVALID_SNAPSHOT");

    const bigFile = join(dir, "huge.json");
    await writeFile(bigFile, " ".repeat(MAX_SNAPSHOT_BYTES + 32), "utf8");
    const bigRes = await loadDashboardSnapshot({
      mode: "snapshot-file",
      snapshotPath: bigFile,
    });
    assert.equal(bigRes.ok, false);
    assert.equal(bigRes.code, "FILE_TOO_LARGE");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
