import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi } from "vitest";
import { AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, EchoModelProvider } from "@future-agi/omega-core";
import { createNightTools } from "../src/night/tools.ts";
import { createNightWorkflow } from "../src/night/workflow.ts";
import { checkpointSaver } from "../src/cli/night.ts";
import { RunLogger } from "../src/log.ts";

describe("Omega Night Shift Crash-Safe Workflow Tests", () => {
  const testDir = path.resolve(process.cwd(), "runs/test_night_run");

  it("completes a run and saves checkpoint, report, and effects", async () => {
    fs.rmSync(testDir, { recursive: true, force: true });
    fs.mkdirSync(testDir, { recursive: true });

    const logger = new RunLogger("test_night_run");
    const model = new EchoModelProvider();
    const tools = new ToolRegistry();
    for (const t of createNightTools("test_night_run")) {
      tools.register(t);
    }
    const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model) });
    const agentSpec = {
      id: "reporter-agent",
      name: "Morning Report Writer",
      instructions: "Write a short report.",
      model: model.id,
      tools: []
    };
    const runner = new AgentWorkflowRunner({
      runtime,
      agents: [agentSpec],
      onEvent: checkpointSaver(testDir, logger)
    });

    const workflow = createNightWorkflow(model);

    // Mock scout_scan implementation or execute with local fixture repo
    const result = await runner.run(workflow, { input: { repo: "depwatch", owner: "theguynextd0r" } });
    expect(result.status).toBe("succeeded");

    const checkpointFile = path.join(testDir, "checkpoint.json");
    expect(fs.existsSync(checkpointFile)).toBe(true);

    const effectsFile = path.resolve(process.cwd(), "runs/test_night_run/effects.jsonl");
    expect(fs.existsSync(effectsFile)).toBe(true);
  });

  it("resumes from checkpoint without re-running scout_scan", async () => {
    fs.rmSync(testDir, { recursive: true, force: true });
    fs.mkdirSync(testDir, { recursive: true });

    const logger = new RunLogger("test_night_run");
    const model = new EchoModelProvider();
    const tools = new ToolRegistry();
    for (const t of createNightTools("test_night_run")) {
      tools.register(t);
    }
    const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(model) });
    const agentSpec = {
      id: "reporter-agent",
      name: "Morning Report Writer",
      instructions: "Write a short report.",
      model: model.id,
      tools: []
    };

    let checkpointCaptured: any = null;
    const runner = new AgentWorkflowRunner({
      runtime,
      agents: [agentSpec],
      onEvent: (event) => {
        checkpointSaver(testDir, logger)(event);
        if (event && event.kind === "workflow.checkpointed" && event.checkpoint && event.checkpoint.superstep === 1) {
          checkpointCaptured = event.checkpoint;
        }
      }
    });

    const workflow = createNightWorkflow(model);

    // Run partway or simulate crash after scout_scan by running and capturing checkpoint at superstep 1 / after scout_scan
    await runner.run(workflow, { input: { repo: "depwatch", owner: "theguynextd0r" } });

    // Read effects.jsonl count of scout_scan calls before resume
    const effectsPath = path.resolve(process.cwd(), "runs/test_night_run/effects.jsonl");
    const effectsLinesBefore = fs.readFileSync(effectsPath, "utf8").trim().split("\n").filter(Boolean);
    const scoutStartsBefore = effectsLinesBefore.filter((l) => l.includes("scout_scan") && l.includes("start")).length;

    // Now resume using runner.resume with the saved checkpoint
    const saved = JSON.parse(fs.readFileSync(path.join(testDir, "checkpoint.json"), "utf8"));
    const resumedResult = await runner.resume(workflow, { input: { repo: "depwatch", owner: "theguynextd0r" } }, { checkpoint: saved.checkpoint });

    expect(resumedResult.status).toBe("succeeded");

    const effectsLinesAfter = fs.readFileSync(effectsPath, "utf8").trim().split("\n").filter(Boolean);
    const scoutStartsAfter = effectsLinesAfter.filter((l) => l.includes("scout_scan") && l.includes("start")).length;

    // scout_scan should NOT have been called again during resume
    expect(scoutStartsAfter).toBe(scoutStartsBefore);
  });
});
