import { lstat, readFile } from "node:fs/promises";
import { basename, isAbsolute } from "node:path";
import { normalizePrismSnapshot } from "./adapter.ts";
import { getSyntheticFixture, listSyntheticProjects } from "./fixtures.ts";
import type { DashboardDataMode, DashboardResponse } from "./types.ts";

export const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024; // 2 MiB hard read cap

export interface SnapshotLoaderConfig {
  mode: DashboardDataMode;
  snapshotPath?: string | null;
  staleAfterSeconds?: number;
  nowSeconds?: number;
}

export interface SnapshotQuery {
  projectId?: string | null;
  selectedLaneId?: string | null;
  fileOverride?: string | null;
}

/**
 * Loads a read-only Prism dashboard view from either:
 * - built-in portable synthetic fixtures (`mode: "synthetic"`), or
 * - an explicitly configured local Prism snapshot JSON file (`mode: "snapshot-file"`).
 *
 * Never opens live Prism Unix sockets, access tokens, SQLite databases, or subprocesses.
 */
export async function loadDashboardSnapshot(
  config: SnapshotLoaderConfig,
  query: SnapshotQuery = {},
): Promise<DashboardResponse> {
  const effectivePath =
    typeof query.fileOverride === "string" && query.fileOverride.trim()
      ? query.fileOverride.trim()
      : (config.snapshotPath ?? "").trim();

  const effectiveMode: DashboardDataMode =
    query.fileOverride && query.fileOverride.trim()
      ? "snapshot-file"
      : config.mode;

  if (effectiveMode === "synthetic") {
    const fixture = getSyntheticFixture(query.projectId);
    if (!fixture) {
      return {
        ok: false,
        code: "PROJECT_NOT_FOUND",
        error: `Synthetic fixture project not found: ${query.projectId ?? "(empty)"}`,
        mode: "synthetic",
      };
    }

    const dashboard = normalizePrismSnapshot(fixture.payload, {
      mode: "synthetic",
      sourceLabel: `fixture:${fixture.id.slice(-3)}`,
      nowSeconds: config.nowSeconds,
      staleAfterSeconds: config.staleAfterSeconds,
      selectedLaneId: query.selectedLaneId,
      isSyntheticOverride: true,
      captionOverride: fixture.caption,
    });
    dashboard.projects = listSyntheticProjects().map((item) => ({
      id: item.id,
      name: item.name,
      goal: item.id === dashboard.project.id ? dashboard.project.goal : null,
      uri: `prism://project/${item.id}`,
      queuePaused: null,
      revision: item.id === dashboard.project.id ? dashboard.project.revision : null,
    }));
    return { ok: true, dashboard };
  }

  if (!effectivePath || effectivePath.includes("\0") || !isAbsolute(effectivePath)) {
    return {
      ok: false,
      code: "INVALID_PATH",
      error:
        "Snapshot file mode requires an absolute path to a regular exported Prism snapshot JSON file.",
      mode: "snapshot-file",
    };
  }

  let stat;
  try {
    stat = await lstat(effectivePath);
  } catch {
    return {
      ok: false,
      code: "FILE_READ_FAILED",
      error: `Unable to read configured snapshot file: ${basename(effectivePath)}`,
      mode: "snapshot-file",
    };
  }

  if (stat.isSymbolicLink() || !stat.isFile()) {
    return {
      ok: false,
      code: "UNSUPPORTED_FILE_TYPE",
      error:
        "Refused to read snapshot path: only regular non-symlink JSON files are permitted.",
      mode: "snapshot-file",
    };
  }

  if (stat.size > MAX_SNAPSHOT_BYTES) {
    return {
      ok: false,
      code: "FILE_TOO_LARGE",
      error: `Snapshot file exceeds the ${Math.floor(MAX_SNAPSHOT_BYTES / (1024 * 1024))} MiB read limit.`,
      mode: "snapshot-file",
    };
  }

  let rawText: string;
  try {
    rawText = await readFile(effectivePath, "utf8");
  } catch {
    return {
      ok: false,
      code: "FILE_READ_FAILED",
      error: `Unable to read configured snapshot file: ${basename(effectivePath)}`,
      mode: "snapshot-file",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      code: "INVALID_JSON",
      error: `Configured snapshot file is not valid JSON: ${basename(effectivePath)}`,
      mode: "snapshot-file",
    };
  }

  try {
    const dashboard = normalizePrismSnapshot(parsed, {
      mode: "snapshot-file",
      sourceLabel: basename(effectivePath),
      nowSeconds: config.nowSeconds,
      staleAfterSeconds: config.staleAfterSeconds,
      selectedLaneId: query.selectedLaneId,
    });
    return { ok: true, dashboard };
  } catch (err) {
    return {
      ok: false,
      code: "INVALID_SNAPSHOT",
      error: err instanceof Error ? err.message : "Invalid Prism snapshot payload.",
      mode: "snapshot-file",
    };
  }
}
