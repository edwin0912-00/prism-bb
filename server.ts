import {
  cliCommand,
  defineCli,
  defineRpcContract,
  type BbPluginApi,
} from "@get-bb/plugin-sdk";
import { listSyntheticProjects } from "./src/fixtures.ts";
import {
  getDashboardInputSchema,
  getDashboardOutputSchema,
  listProjectsInputSchema,
  listProjectsOutputSchema,
  type GetDashboardInput,
  type ListProjectsInput,
  type ListProjectsOutput,
} from "./src/schema.ts";
import { loadDashboardSnapshot } from "./src/snapshot-source.ts";
import type { DashboardDataMode, DashboardResponse } from "./src/types.ts";

export const rpcContract = defineRpcContract({
  getDashboard: {
    input: getDashboardInputSchema,
    output: getDashboardOutputSchema,
  },
  listProjects: {
    input: listProjectsInputSchema,
    output: listProjectsOutputSchema,
  },
});

export interface PluginSettingsValues {
  mode: string;
  snapshotPath: string;
  staleAfterSeconds: number;
}

function resolveMode(raw: string | undefined): DashboardDataMode {
  return raw === "snapshot-file" ? "snapshot-file" : "synthetic";
}

export function createReadOnlyHandlers(
  readSettings: () => Promise<PluginSettingsValues>,
) {
  async function getDashboard(
    input: GetDashboardInput = {},
  ): Promise<DashboardResponse> {
    const cfg = await readSettings();
    const mode = input.mode ?? resolveMode(cfg.mode);
    return loadDashboardSnapshot(
      {
        mode,
        snapshotPath: cfg.snapshotPath,
        staleAfterSeconds: cfg.staleAfterSeconds,
      },
      {
        projectId: input.projectId ?? null,
        selectedLaneId: input.selectedLaneId ?? null,
      },
    );
  }

  async function listProjects(
    input: ListProjectsInput = {},
  ): Promise<ListProjectsOutput> {
    const cfg = await readSettings();
    const configuredMode = resolveMode(cfg.mode);
    const activeMode = input.mode ?? configuredMode;
    const hasConfiguredFile = Boolean(cfg.snapshotPath.trim());

    if (activeMode === "synthetic") {
      return {
        configuredMode,
        activeMode,
        hasConfiguredFile,
        isSynthetic: true,
        projects: listSyntheticProjects(),
      };
    }

    const loaded = await loadDashboardSnapshot({
      mode: "snapshot-file",
      snapshotPath: cfg.snapshotPath,
      staleAfterSeconds: cfg.staleAfterSeconds,
    });
    if (!loaded.ok) {
      return {
        configuredMode,
        activeMode,
        hasConfiguredFile,
        isSynthetic: false,
        projects: [],
      };
    }
    return {
      configuredMode,
      activeMode,
      hasConfiguredFile,
      isSynthetic: loaded.dashboard.source.isSynthetic,
      projects: loaded.dashboard.projects.map((p) => ({
        id: p.id,
        name: p.name,
      })),
    };
  }

  return { getDashboard, listProjects };
}

export default async function plugin(bb: BbPluginApi) {
  const settings = bb.settings.define({
    mode: {
      type: "string",
      label: "Data mode (synthetic or snapshot-file)",
      default: "synthetic",
    },
    snapshotPath: {
      type: "string",
      label: "Read-only Prism snapshot JSON path (optional)",
      default: "",
    },
    staleAfterSeconds: {
      type: "number",
      label: "Snapshot staleness threshold in seconds",
      default: 900,
    },
  });

  const readSettings = async (): Promise<PluginSettingsValues> => {
    const current = await settings.get();
    return {
      mode: typeof current.mode === "string" ? current.mode : "synthetic",
      snapshotPath:
        typeof current.snapshotPath === "string" ? current.snapshotPath : "",
      staleAfterSeconds:
        typeof current.staleAfterSeconds === "number" &&
        Number.isFinite(current.staleAfterSeconds)
          ? current.staleAfterSeconds
          : 900,
    };
  };

  const handlers = createReadOnlyHandlers(readSettings);

  // Strictly read-only RPC surface: zero mutating endpoints, zero agent tools.
  bb.rpc.register(rpcContract, handlers);

  bb.cli.register(
    defineCli({
      name: "prism-status",
      summary: "Inspect read-only Prism runtime snapshot data",
      commands: {
        status: cliCommand({
          summary: "Print normalized read-only Prism status JSON",
          options: {
            project: {
              type: "string",
              description: "Synthetic fixture project UUID",
            },
            file: {
              type: "string",
              description: "Absolute path to an exported Prism snapshot JSON file",
            },
          },
          async run(input) {
            const cfg = await readSettings();
            const fileOverride =
              typeof input.options.file === "string" ? input.options.file : null;
            const res = await loadDashboardSnapshot(
              {
                mode: fileOverride ? "snapshot-file" : resolveMode(cfg.mode),
                snapshotPath: cfg.snapshotPath,
                staleAfterSeconds: cfg.staleAfterSeconds,
              },
              {
                projectId:
                  typeof input.options.project === "string"
                    ? input.options.project
                    : null,
                fileOverride,
              },
            );
            return {
              exitCode: res.ok ? 0 : 1,
              stdout: JSON.stringify(res, null, 2),
            };
          },
        }),
      },
    }),
  );

  bb.log.info("prism-status read-only plugin loaded");
}
