import type {
  DashboardDataMode,
  DashboardResponse,
  PrismDashboardView,
} from "./types.ts";

export interface StandardSchemaIssue {
  message: string;
  path?: ReadonlyArray<string | number>;
}

export type StandardSchemaResult<T> =
  | { value: T; issues?: undefined }
  | { issues: ReadonlyArray<StandardSchemaIssue> };

export interface StandardSchemaV1<Input = unknown, Output = Input> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => StandardSchemaResult<Output>;
    readonly types?: {
      readonly input: Input;
      readonly output: Output;
    };
  };
}

function makeSchema<T>(
  validate: (value: unknown) => StandardSchemaResult<T>,
): StandardSchemaV1<T, T> {
  return {
    "~standard": {
      version: 1,
      vendor: "bb-plugin-prism",
      validate,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidMode(value: unknown): value is DashboardDataMode {
  return value === "synthetic" || value === "snapshot-file";
}

export interface GetDashboardInput {
  mode?: DashboardDataMode;
  projectId?: string | null;
  selectedLaneId?: string | null;
}

export interface ListProjectsInput {
  mode?: DashboardDataMode;
}

export interface ListProjectsOutput {
  configuredMode: DashboardDataMode;
  activeMode: DashboardDataMode;
  hasConfiguredFile: boolean;
  isSynthetic: boolean;
  projects: Array<{ id: string; name: string }>;
}

export const getDashboardInputSchema: StandardSchemaV1<
  GetDashboardInput,
  GetDashboardInput
> = makeSchema<GetDashboardInput>((raw) => {
  if (raw === undefined || raw === null) {
    return { value: {} };
  }
  if (!isRecord(raw)) {
    return { issues: [{ message: "Expected object input for getDashboard." }] };
  }
  const out: GetDashboardInput = {};
  if (raw.mode !== undefined) {
    if (!isValidMode(raw.mode)) {
      return {
        issues: [
          {
            message: 'mode must be "synthetic" or "snapshot-file".',
            path: ["mode"],
          },
        ],
      };
    }
    out.mode = raw.mode;
  }
  if (raw.projectId !== undefined && raw.projectId !== null) {
    if (typeof raw.projectId !== "string" || raw.projectId.length > 128) {
      return {
        issues: [
          {
            message: "projectId must be a string up to 128 characters.",
            path: ["projectId"],
          },
        ],
      };
    }
    out.projectId = raw.projectId;
  } else if (raw.projectId === null) {
    out.projectId = null;
  }
  if (raw.selectedLaneId !== undefined && raw.selectedLaneId !== null) {
    if (
      typeof raw.selectedLaneId !== "string" ||
      raw.selectedLaneId.length > 160
    ) {
      return {
        issues: [
          {
            message: "selectedLaneId must be a string up to 160 characters.",
            path: ["selectedLaneId"],
          },
        ],
      };
    }
    out.selectedLaneId = raw.selectedLaneId;
  } else if (raw.selectedLaneId === null) {
    out.selectedLaneId = null;
  }
  return { value: out };
});

export const getDashboardOutputSchema: StandardSchemaV1<
  DashboardResponse,
  DashboardResponse
> = makeSchema<DashboardResponse>((raw) => {
  if (!isRecord(raw) || typeof raw.ok !== "boolean") {
    return { issues: [{ message: "Dashboard response must contain boolean ok." }] };
  }
  if (raw.ok === false) {
    if (
      typeof raw.code !== "string" ||
      typeof raw.error !== "string" ||
      !isValidMode(raw.mode)
    ) {
      return { issues: [{ message: "Invalid dashboard error payload." }] };
    }
    return { value: raw as unknown as DashboardResponse };
  }
  const dashboard = raw.dashboard;
  if (
    !isRecord(dashboard) ||
    !isRecord(dashboard.project) ||
    !isRecord(dashboard.source) ||
    dashboard.source.readOnly !== true ||
    !Array.isArray(dashboard.lanes) ||
    !Array.isArray(dashboard.sessions)
  ) {
    return {
      issues: [
        { message: "Invalid read-only dashboard payload returned by handler." },
      ],
    };
  }
  return {
    value: { ok: true, dashboard: dashboard as unknown as PrismDashboardView },
  };
});

export const listProjectsInputSchema: StandardSchemaV1<
  ListProjectsInput,
  ListProjectsInput
> = makeSchema<ListProjectsInput>((raw) => {
  if (raw === undefined || raw === null) {
    return { value: {} };
  }
  if (!isRecord(raw)) {
    return { issues: [{ message: "Expected object input for listProjects." }] };
  }
  if (raw.mode !== undefined && !isValidMode(raw.mode)) {
    return {
      issues: [
        {
          message: 'mode must be "synthetic" or "snapshot-file".',
          path: ["mode"],
        },
      ],
    };
  }
  return {
    value: raw.mode !== undefined ? { mode: raw.mode } : {},
  };
});

export const listProjectsOutputSchema: StandardSchemaV1<
  ListProjectsOutput,
  ListProjectsOutput
> = makeSchema<ListProjectsOutput>((raw) => {
  if (
    !isRecord(raw) ||
    !isValidMode(raw.configuredMode) ||
    !isValidMode(raw.activeMode) ||
    typeof raw.hasConfiguredFile !== "boolean" ||
    typeof raw.isSynthetic !== "boolean" ||
    !Array.isArray(raw.projects)
  ) {
    return { issues: [{ message: "Invalid listProjects output payload." }] };
  }
  return { value: raw as unknown as ListProjectsOutput };
});
