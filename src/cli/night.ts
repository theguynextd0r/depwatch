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

function formatDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const yyyy = date.getFullYear();
  const MM = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const HH = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `${yyyy}-${MM}-${dd}-${HH}${mm}`;
}

export function formatISOTime(date: Date): string {
  return date.toISOString();
}

function updateFixJournal(runDir: string, findings: any[], fixPlan: any) {
  const fixesPath = path.join(runDir, "fixes.json");
  let existingFixes: Record<string, string> = {};
  if (fs.existsSync(fixesPath)) {
    try {
      existingFixes = JSON.parse(fs.readFileSync(fixesPath, "utf8"));
    } catch {
      existingFixes = {};
    }
  }

  const fixableMap = new Set((fixPlan.fixable || []).map((f: any) => f.packageName));
  const needsHumanMap = new Set((fixPlan.needsHuman || []).map((f: any) => f.packageName));

  for (const f of findings) {
    const pkg = f.packageName;
    if (existingFixes[pkg] === "done") continue;
    if (fixableMap.has(pkg)) {
      existingFixes[pkg] = "planned"; // or done if executed
    } else if (needsHumanMap.has(pkg)) {
      existingFixes[pkg] = "needs_human";
    } else {
      existingFixes[pkg] = "planned";
    }
  }

  const tmpPath = `${fixesPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(existingFixes, null, 2));
  fs.renameSync(tmpPath, fixesPath);
}

function generateMorningReportCodeTable(fixPlan: any): string {
  let table = "| Package | Installed | Fixed | Direct/Trans | Imported | Status | Reason |\n";
  table += "|---|---|---|---|---|---|---|\n";
  
  const fixable = fixPlan.fixable || [];
  const needsHuman = fixPlan.needsHuman || [];

  for (const f of fixable) {
    table += `| ${f.packageName} | ${f.packageVersion} | ${f.fixedVersion} | ${f.direct ? "direct" : "transitive"} | ${f.imported ? "yes" : "no"} | fixable | ${f.reason} |\n`;
  }
  for (const f of needsHuman) {
    table += `| ${f.packageName} | ${f.packageVersion} | none | ${f.direct ? "direct" : "transitive"} | ${f.imported ? "yes" : "no"} | needs_human | ${f.reason} |\n`;
  }
  return table;
}

export async function sleepMs(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

  const now = new Date();
  const nightId = `night-${formatDate(now)}`;
  const nightDir = path.resolve(process.cwd(), `runs/${nightId}`);
  fs.mkdirSync(nightDir, { recursive: true });

  const nightJsonPath = path.join(nightDir, "night.json");
  const nightLogPath = path.join(nightDir, "night.log");

  function logNight(msg: string) {
    const line = `[${formatISOTime(new Date())}] ${msg}`;
    fs.appendFileSync(nightLogPath, line + "\n");
  }

  let deadline: number;
  if (fs.existsSync(nightJsonPath)) {
    try {
      const savedNight = JSON.parse(fs.readFileSync(nightJsonPath, "utf8"));
      deadline = savedNight.deadline;
      logNight(`RESUMED night session from ${nightJsonPath}`);
    } catch {
      deadline = now.getTime() + hours * 3600 * 1000;
      fs.writeFileSync(nightJsonPath, JSON.stringify({ deadline, hours, everyMinutes }, null, 2));
    }
  } else {
    deadline = now.getTime() + hours * 3600 * 1000;
    fs.writeFileSync(nightJsonPath, JSON.stringify({ deadline, hours, everyMinutes }, null, 2));
    logNight(`NIGHT START: hours=${hours}, everyMinutes=${everyMinutes}`);
  }

  let cycleNumber = 1;
  while (Date.now() < deadline) {
    logNight(`CYCLE ${cycleNumber} START`);

    for (const repoItem of repos) {
      const repoObj = typeof repoItem === "string" ? { owner: config.owner, name: repoItem } : repoItem;
      const owner = repoObj.owner || config.owner;
      const repoName = repoObj.name;
      const runId = `night_${repoName}_${Date.now()}`;
      const runDir = path.join(nightDir, runId);
      fs.mkdirSync(runDir, { recursive: true });

      const logger = new RunLogger(runId);
      logger.log("RUN_START", `Starting night shift run for ${owner}/${repoName}`);
      logNight(`RUN ${runId} START (${owner}/${repoName})`);

      const checkpointPath = path.join(runDir, "checkpoint.json");
      const donePath = path.join(runDir, "done");

      const tools = new ToolRegistry();
      for (const t of createNightTools(runId)) tools.register(t);

      const providers = new ProviderRegistry();
      providers.register(model);

      const runtime = new OmegaRuntime({ tools, providers });
      const agentSpec = {
        id: "reporter-agent",
        name: "Morning Report Writer",
        instructions: "Write a 3-sentence summary at the top. Do not output versions in the summary. The table and all numbers are built by code from the tool results.",
        model: model.id,
        tools: []
      };

      const runner = new AgentWorkflowRunner({
        runtime,
        agents: [agentSpec],
        onEvent: checkpointSaver(runDir, logger)
      });

      const workflow = createNightWorkflow(model);
      const input = { repo: repoName, owner, now: new Date().toISOString() };

      try {
        let workflowResult: any;
        if (fs.existsSync(checkpointPath) && !fs.existsSync(donePath)) {
          const saved = JSON.parse(fs.readFileSync(checkpointPath, "utf8"));
          logger.log("RESUME", `RESUMED from superstep ${saved.checkpoint.superstep}, skipping completed: [${saved.checkpoint.completedNodeIds.join(", ")}]`);
          logNight(`RESUMED run ${runId} from superstep ${saved.checkpoint.superstep}`);
          workflowResult = await runner.resume(workflow, { input }, { checkpoint: saved.checkpoint });
        } else {
          workflowResult = await runner.run(workflow, { input });
        }

        // Extract findings & fixPlan from workflow result nodes or run execution
        // We can inspect runner results or tools execution artifacts / node states
        // In OmegaRuntime, workflowResult usually has nodes or we can read state
        const findings = workflowResult?.nodes?.scout_scan?.content?.findings || [];
        const fixPlan = workflowResult?.nodes?.fixer_plan?.content || { fixable: [], needsHuman: [] };

        updateFixJournal(runDir, findings, fixPlan);

        const codeTable = generateMorningReportCodeTable(fixPlan);
        const llmSummary = String(workflowResult?.output || "Morning scan completed successfully.");
        const fullReport = `${llmSummary}\n\n${codeTable}`;

        fs.writeFileSync(path.join(runDir, "morning-report.md"), fullReport);
        fs.writeFileSync(donePath, String(new Date().toISOString()));
        logger.log("COMPLETE", "Run completed successfully");
        logNight(`STEP run_${runId} done`);
      } catch (err: any) {
        logger.log("ERROR", err.message || String(err));
        logNight(`ERROR in run ${runId}: ${err.message || String(err)}`);
      }
    }

    logNight(`CYCLE ${cycleNumber} END`);

    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      break;
    }

    const sleepDurationMs = Math.min(everyMinutes * 60 * 1000, remainingMs);
    const wakeTime = new Date(Date.now() + sleepDurationMs);
    logNight(`SLEEP until ${wakeTime.toISOString()}`);

    if (process.env.TEST_FAST_CLOCK === "true") {
      // For tests, do not actually wait long or use fake clock
      break;
    }

    await sleepMs(sleepDurationMs);
    cycleNumber++;
  }

  logNight("NIGHT END");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  void main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
