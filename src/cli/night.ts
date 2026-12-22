import fs from "node:fs";
import path from "node:path";
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ProviderRegistry,
  ToolRegistry,
  EchoModelProvider,
  chatCompletionsModel
} from "@future-agi/omega-core";
import { loadConfig } from "../config.ts";
import { RunLogger } from "../log.ts";
import { createNightTools } from "../night/tools.ts";
import { createNightWorkflow } from "../night/workflow.ts";

function getModel() {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return new EchoModelProvider();
  }
  return chatCompletionsModel({
    id: "groq",
    baseUrl: "https://api.groq.com/openai/v1",
    apiKey,
    model: "openai/gpt-oss-120b"
  });
}

export function checkpointSaver(runDir: string, logger: RunLogger) {
  return (event: any) => {
    if (event.kind !== "workflow.checkpointed") return;
    fs.mkdirSync(runDir, { recursive: true });
    const tmpFile = path.join(runDir, "checkpoint.json.tmp");
    const destFile = path.join(runDir, "checkpoint.json");
    fs.writeFileSync(tmpFile, JSON.stringify({ workflowRunId: event.workflowRunId, checkpoint: event.checkpoint }, null, 2));
    fs.renameSync(tmpFile, destFile);

    logger.log("CHECKPOINT", `Superstep ${event.checkpoint.superstep} checkpointed, next nodes: [${event.checkpoint.nextNodeIds.join(", ")}]`);
  };
}

async function main() {
  const args = process.argv.slice(2);
  let hours = 6;
  let everyMinutes = 30;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--hours" && args[i + 1]) {
      hours = Number(args[i + 1]);
      i++;
    } else if (args[i] === "--every" && args[i + 1]) {
      everyMinutes = Number(args[i + 1]);
      i++;
    }
  }

  const config = loadConfig();
  const repos = config.repos && config.repos.length > 0 ? config.repos : [{ owner: config.owner, name: "depwatch" }];

  const model = getModel();

  for (const repoItem of repos) {
    const repoObj = typeof repoItem === "string" ? { owner: config.owner, name: repoItem } : repoItem;
    const owner = repoObj.owner || config.owner;
    const repoName = repoObj.name;
    const runId = `night_${repoName}_${Date.now()}`;
    const runDir = path.resolve(process.cwd(), `runs/${runId}`);
    fs.mkdirSync(runDir, { recursive: true });

    const logger = new RunLogger(runId);
    logger.log("NIGHT_START", `Starting night shift run for ${owner}/${repoName}`);

    const checkpointPath = path.join(runDir, "checkpoint.json");
    const donePath = path.join(runDir, "done");

    const tools = new ToolRegistry();
    for (const t of createNightTools(runId)) tools.register(t);

    const providers = new ProviderRegistry();
    if (model instanceof EchoModelProvider) {
      providers.register(model);
    } else {
      providers.register(model);
    }

    const runtime = new OmegaRuntime({ tools, providers });
    const agentSpec = {
      id: "reporter-agent",
      name: "Morning Report Writer",
      instructions: "Write a short, honest Morning Report summarizing the scan and fix plan.",
      model: model.id,
      tools: []
    };

    const runner = new AgentWorkflowRunner({
      runtime,
      agents: [agentSpec],
      onEvent: checkpointSaver(runDir, logger)
    });

    const workflow = createNightWorkflow(model);
    const input = { repo: repoName, owner };

    try {
      if (fs.existsSync(checkpointPath) && !fs.existsSync(donePath)) {
        const saved = JSON.parse(fs.readFileSync(checkpointPath, "utf8"));
        logger.log("RESUME", `RESUMED from superstep ${saved.checkpoint.superstep}, skipping completed: [${saved.checkpoint.completedNodeIds.join(", ")}]`);
        const resumedResult = await runner.resume(workflow, { input }, { checkpoint: saved.checkpoint });
        fs.writeFileSync(path.join(runDir, "morning-report.md"), String(resumedResult.output || "No report generated."));
        fs.writeFileSync(donePath, String(new Date().toISOString()));
        logger.log("COMPLETE", "Resumed run completed successfully");
      } else {
        const runResult = await runner.run(workflow, { input });
        fs.writeFileSync(path.join(runDir, "morning-report.md"), String(runResult.output || "No report generated."));
        fs.writeFileSync(donePath, String(new Date().toISOString()));
        logger.log("COMPLETE", "Run completed successfully");
      }
    } catch (err: any) {
      logger.log("ERROR", err.message || String(err));
      throw err;
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  void main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
