import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";
import {
  getDashboardInputSchema,
  getDashboardOutputSchema,
  listProjectsInputSchema,
  listProjectsOutputSchema,
} from "../src/schema.ts";
import { loadDashboardSnapshot } from "../src/snapshot-source.ts";
import { listSyntheticProjects, SYNTHETIC_FIXTURES } from "../src/fixtures.ts";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

// In-memory stub for @get-bb/plugin-sdk so built dist/server.js executes offline with zero node_modules.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@get-bb/plugin-sdk") {
      return { url: "prism-test-sdk://plugin-sdk", shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "prism-test-sdk://plugin-sdk") {
      return {
        format: "module",
        shortCircuit: true,
        source: `
          export function defineRpcContract(contract) { return contract; }
          export function defineCli(cli) { return cli; }
          export function cliCommand(cmd) { return cmd; }
        `,
      };
    }
    return nextLoad(url, context);
  },
});

function isStandardSchemaV1(schema) {
  const std = schema && schema["~standard"];
  return (
    typeof std === "object" &&
    std !== null &&
    std.version === 1 &&
    typeof std.vendor === "string" &&
    typeof std.validate === "function"
  );
}

test("RPC wire schemas satisfy Standard Schema v1 contract required by BB", async () => {
  for (const schema of [
    getDashboardInputSchema,
    getDashboardOutputSchema,
    listProjectsInputSchema,
    listProjectsOutputSchema,
  ]) {
    assert.equal(isStandardSchemaV1(schema), true);
  }

  const validInput = getDashboardInputSchema["~standard"].validate({
    mode: "synthetic",
    projectId: SYNTHETIC_FIXTURES[0].id,
  });
  assert.equal("issues" in validInput && validInput.issues !== undefined, false);

  const invalidMode = getDashboardInputSchema["~standard"].validate({
    mode: "live-socket",
  });
  assert.equal(Array.isArray(invalidMode.issues), true);

  const loaded = await loadDashboardSnapshot({ mode: "synthetic" });
  const validOutput = getDashboardOutputSchema["~standard"].validate(loaded);
  assert.equal("issues" in validOutput && validOutput.issues !== undefined, false);

  const badOutput = getDashboardOutputSchema["~standard"].validate({
    ok: true,
    dashboard: { source: { readOnly: false } },
  });
  assert.equal(Array.isArray(badOutput.issues), true);

  const listOut = listProjectsOutputSchema["~standard"].validate({
    configuredMode: "synthetic",
    activeMode: "synthetic",
    hasConfiguredFile: false,
    isSynthetic: true,
    projects: listSyntheticProjects(),
  });
  assert.equal("issues" in listOut && listOut.issues !== undefined, false);
});

test("server.ts registers only read-only surfaces and zero mutating or agent hooks", async () => {
  const source = await readFile(join(ROOT, "server.ts"), "utf8");

  // Required read-only SDK registrations
  assert.match(source, /defineRpcContract\(/);
  assert.match(source, /bb\.rpc\.register\(/);
  assert.match(source, /bb\.settings\.define\(/);
  assert.match(source, /bb\.cli\.register\(/);

  // Explicitly forbidden privileged / mutating / agent surfaces
  assert.equal(/bb\.agents\.registerTool/.test(source), false);
  assert.equal(/bb\.agents\.contributeInstructions/.test(source), false);
  assert.equal(/child_process/.test(source), false);
  assert.equal(/orchid\.sock/.test(source), false);
  assert.equal(/access-token/.test(source), false);
  assert.equal(/fetch\(/.test(source), false);
});

test("manifest and built metadata (when dist exists) declare valid BB plugin identity", async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.name, "bb-plugin-prism");
  assert.equal(pkg.bb.server, "./server.ts");
  assert.equal(pkg.bb.app, "./app.tsx");
  assert.equal(pkg.dependencies, undefined, "no third-party runtime dependencies");
  assert.equal(pkg.keywords.includes("bb-plugin"), true);

  // Verify compiled dist/ artifacts if built
  let serverMetaText = null;
  try {
    serverMetaText = await readFile(join(ROOT, "dist", "server.meta.json"), "utf8");
  } catch {
    serverMetaText = null;
  }
  if (serverMetaText !== null) {
    const serverMeta = JSON.parse(serverMetaText);
    const appMeta = JSON.parse(await readFile(join(ROOT, "dist", "app.meta.json"), "utf8"));
    assert.equal(serverMeta.pluginId, "prism");
    assert.equal(appMeta.pluginId, "prism");
    assert.equal(appMeta.runtimeSlots.includes("pluginSdkApp"), true);
    assert.equal(appMeta.runtimeSlots.includes("react"), true);
  }
});

test("compiled dist/server.js registers read-only RPC + CLI and serves synthetic and file snapshots", async () => {
  const mod = await import(pathToFileURL(join(ROOT, "dist", "server.js")).href);
  assert.equal(typeof mod.default, "function");

  const host = {
    settingsDef: null,
    settingsValues: {
      mode: "synthetic",
      snapshotPath: "",
      staleAfterSeconds: 900,
    },
    contract: null,
    handlers: null,
    cli: null,
    logs: [],
    agentToolsRegistered: 0,
  };

  const mockBb = {
    settings: {
      define(def) {
        host.settingsDef = def;
        return {
          async get() {
            return host.settingsValues;
          },
        };
      },
    },
    rpc: {
      register(contract, handlers) {
        host.contract = contract;
        host.handlers = handlers;
      },
    },
    cli: {
      register(cli) {
        host.cli = cli;
      },
    },
    agents: {
      registerTool() {
        host.agentToolsRegistered += 1;
      },
      contributeInstructions() {
        host.agentToolsRegistered += 1;
      },
    },
    log: {
      info(msg) {
        host.logs.push(msg);
      },
    },
  };

  await mod.default(mockBb);

  assert.equal(host.agentToolsRegistered, 0);
  assert.deepEqual(Object.keys(host.contract).sort(), ["getDashboard", "listProjects"]);
  for (const spec of Object.values(host.contract)) {
    assert.equal(isStandardSchemaV1(spec.input), true);
    assert.equal(isStandardSchemaV1(spec.output), true);
  }

  const projectsRes = await host.handlers.listProjects({});
  assert.equal(projectsRes.isSynthetic, true);
  assert.equal(projectsRes.projects.length, 2);

  const dashRes = await host.handlers.getDashboard({
    projectId: SYNTHETIC_FIXTURES[1].id,
  });
  assert.equal(dashRes.ok, true);
  assert.equal(dashRes.dashboard.project.id, SYNTHETIC_FIXTURES[1].id);
  assert.equal(dashRes.dashboard.source.readOnly, true);
  assert.equal(dashRes.dashboard.source.isSynthetic, true);

  const unconfiguredFile = await host.handlers.getDashboard({
    mode: "snapshot-file",
  });
  assert.equal(unconfiguredFile.ok, false);
  assert.equal(unconfiguredFile.code, "INVALID_PATH");

  // Exercise compiled read-only CLI command with both synthetic and temp file modes
  const cliSynthetic = await host.cli.commands.status.run({ options: {} });
  assert.equal(cliSynthetic.exitCode, 0);
  assert.equal(JSON.parse(cliSynthetic.stdout).ok, true);

  const dir = await mkdtemp(join(tmpdir(), "prism-bb-cli-"));
  try {
    const snapFile = join(dir, "snapshot.json");
    await writeFile(snapFile, JSON.stringify(SYNTHETIC_FIXTURES[0].payload), "utf8");
    const cliFile = await host.cli.commands.status.run({
      options: { file: snapFile },
    });
    assert.equal(cliFile.exitCode, 0);
    const parsed = JSON.parse(cliFile.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.dashboard.source.mode, "snapshot-file");
    assert.equal(parsed.dashboard.source.sourceLabel, "snapshot.json");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
