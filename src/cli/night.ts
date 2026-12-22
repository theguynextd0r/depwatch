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
  let existingFixes: Record<string, any> = {};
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
    if (existingFixes[pkg] && existingFixes[pkg].status) continue;
    if (fixableMap.has(pkg)) {
      existingFixes[pkg] = { status: "planned" };
    } else if (needsHumanMap.has(pkg)) {
      existingFixes[pkg] = { status: "needs_human", reason: "needs human attention" };
    } else {
      existingFixes[pkg] = { status: "planned" };
    }
  }

  const tmpPath = `${fixesPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(existingFixes, null, 2));
  fs.renameSync(tmpPath, fixesPath);
}

function generateMorningReportCodeTable(fixPlan: any, fixerResults: any[] = []): string {
  let table = "| Package | Installed | Fixed | Direct/Trans | Imported | Status | Reason | PR |\n";
  table += "|---|---|---|---|---|---|---|---|\n";
  
  const fixable = fixPlan.fixable || [];
  const needsHuman = fixPlan.needsHuman || [];

  const resultsMap = new Map();
  for (const r of fixerResults) {
    resultsMap.set(r.packageName, r);
  }

  for (const f of fixable) {
    const res = resultsMap.get(f.packageName);
    const status = res?.status || "fixable";
    const reason = res?.reason || f.reason;
    const pr = res?.prUrl ? `[PR](${res.prUrl})` : "-";
    table += `| ${f.packageName} | ${f.packageVersion} | ${f.fixedVersion} | ${f.direct ? "direct" : "transitive"} | ${f.imported ? "yes" : "no"} | ${status} | ${reason} | ${pr} |\n`;
  }
  for (const f of needsHuman) {
    const res = resultsMap.get(f.packageName);
    const status = res?.status || "needs_human";
    const reason = res?.reason || f.reason;
    table += `| ${f.packageName} | ${f.packageVersion} | none | ${f.direct ? "direct" : "transitive"} | ${f.imported ? "yes" : "no"} | ${status} | ${reason} | - |\n`;
  }
  return table;
}

export async function sleepMs(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function stepContent(result: any, nodeId: string): any {
  const step = result.steps?.findLast((s: any) => s.nodeId === nodeId);
  return step?.output?.content;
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

  // Prompt 06: scan runs/night-*/night.json (newest first) and REUSE the first night whose deadline is still in the future and that has no "ended" flag
  let reusedNightDir: string | undefined = undefined;
  let deadline: number = 0;

  const runsDir = path.resolve(process.cwd(), "runs");
  if (fs.existsSync(runsDir)) {
    const nightFolders = fs.readdirSync(runsDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith("night-"))
      .map((d) => d.name)
      .sort()
      .reverse();

    for (const nf of nightFolders) {
      const candidateDir = path.join(runsDir, nf);
      const nJsonPath = path.join(candidateDir, "night.json");
      if (fs.existsSync(nJsonPath)) {
        try {
          const data = JSON.parse(fs.readFileSync(nJsonPath, "utf8"));
          if (data && !data.ended && data.deadline && data.deadline > now.getTime()) {
            reusedNightDir = candidateDir;
            deadline = data.deadline;
            everyMinutes = data.everyMinutes || 30;
            hours = data.hours || 6;
            break;
          }
        } catch {}
      }
    }
  }

  let nightDir: string;
  let nightJsonPath: string;
  let nightLogPath: string;

  function logNight(msg: string) {
    const line = `[${formatISOTime(new Date())}] ${msg}`;
    fs.appendFileSync(nightLogPath, line + "\n");
  }

  if (reusedNightDir) {
    nightDir = reusedNightDir;
    nightJsonPath = path.join(nightDir, "night.json");
    nightLogPath = path.join(nightDir, "night.log");
    logNight(`RESUMED night ${path.basename(nightDir)}`);
  } else {
    const nightId = `night-${formatDate(now)}`;
    nightDir = path.resolve(runsDir, nightId);
    fs.mkdirSync(nightDir, { recursive: true });
    nightJsonPath = path.join(nightDir, "night.json");
    nightLogPath = path.join(nightDir, "night.log");
    deadline = now.getTime() + hours * 3600 * 1000;
    fs.writeFileSync(nightJsonPath, JSON.stringify({ deadline, hours, everyMinutes, ended: false }, null, 2));
    logNight(`NIGHT START: hours=${hours}, everyMinutes=${everyMinutes}`);
  }

  let cycleNumber = 1;
  while (Date.now() < deadline) {
    logNight(`CYCLE ${cycleNumber} START`);

    for (const repoItem of repos) {
      const repoObj = typeof repoItem === "string" ? { owner: config.owner, name: repoItem } : repoItem;
      const owner = repoObj.owner || config.owner;
      const repoName = repoObj.name;

      // RESUME BUG fix: check existing run folder for this repo in nightDir with checkpoint.json and no "done" file
      let runId: string | undefined = undefined;
      let runDir: string | undefined = undefined;

      const entries = fs.existsSync(nightDir) ? fs.readdirSync(nightDir, { withFileTypes: true }) : [];
      for (const entry of entries) {
        if (entry.isDirectory() && entry.name.startsWith(`night_${repoName}_`)) {
          const candidateDir = path.join(nightDir, entry.name);
          const cpPath = path.join(candidateDir, "checkpoint.json");
          const doneFilePath = path.join(candidateDir, "done");
          if (fs.existsSync(cpPath) && !fs.existsSync(doneFilePath)) {
            runId = entry.name;
            runDir = candidateDir;
            break;
          }
        }
      }

      if (!runId || !runDir) {
        runId = `night_${repoName}_${Date.now()}`;
        runDir = path.join(nightDir, runId);
      }
      fs.mkdirSync(runDir, { recursive: true });

      const logger = new RunLogger(runId);
      logger.log("RUN_START", `Starting night shift run for ${owner}/${repoName}`);
      logNight(`RUN ${runId} START (${owner}/${repoName})`);

      const checkpointPath = path.join(runDir, "checkpoint.json");
      const donePath = path.join(runDir, "done");

      const tools = new ToolRegistry();
      for (const t of createNightTools(runDir, logNight)) tools.register(t);

      const providers = new ProviderRegistry();
      providers.register(model);

      const runtime = new OmegaRuntime({ tools, providers });
      const agentSpec = {
        id: "reporter-agent",
        name: "Morning Report Writer",
        instructions: "Write a 3-sentence summary at the top. Do not output versions, tables, or check marks in the summary. The findings table and all numbers are built entirely by code from the tool results.",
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
          logNight(`RESUMED ${runId} from superstep ${saved.checkpoint.superstep}, skipping completed: [${saved.checkpoint.completedNodeIds.join(", ")}]`);
          workflowResult = await runner.resume(workflow, { input }, { checkpoint: saved.checkpoint });
        } else {
          workflowResult = await runner.run(workflow, { input });
        }

        const scoutContent = stepContent(workflowResult, "scout_scan") || {};
        const fixerPlanContent = stepContent(workflowResult, "fixer_plan") || {};
        const fixerApplyContent = stepContent(workflowResult, "fixer_apply") || {};

        const findings = scoutContent.findings || [];
        const findingsCount = scoutContent.findingsCount ?? findings.length;
        const fixPlan = fixerPlanContent;
        const fixerResults = fixerApplyContent.results || [];

        updateFixJournal(runDir, findings, fixPlan);

        const codeTable = generateMorningReportCodeTable(fixPlan, fixerResults);

        const vulnerable = findingsCount;
        const prsOpen = fixerApplyContent.openPrCount ?? fixerResults.filter((r: any) => r.status === "done" && r.prUrl).length;
        const needsHuman = fixerApplyContent.totalNeedsHuman ?? ((fixPlan.needsHuman || []).length + fixerResults.filter((r: any) => r.status === "needs_human").length);

        const atGlanceLine = `**At a glance:** ${vulnerable} vulnerable · ${prsOpen} draft PRs open (tested + SonarQube-checked) · ${needsHuman} need a human`;
        
        // Extract reporter text properly (avoid [object Object])
        let rawSummary = workflowResult?.output;
        if (typeof rawSummary === "object" && rawSummary !== null) {
          rawSummary = rawSummary.text || rawSummary.content || JSON.stringify(rawSummary);
        } else if (typeof rawSummary !== "string") {
          rawSummary = String(rawSummary || "Morning scan completed successfully.");
        }
        // If workflowResult.steps has reporter agent step output
        const reporterStep = workflowResult.steps?.findLast((s: any) => s.nodeId === "reporter");
        if (reporterStep?.output) {
          const out = reporterStep.output;
          if (typeof out === "string") rawSummary = out;
          else if (typeof out.content === "string") rawSummary = out.content;
          else if (typeof out.text === "string") rawSummary = out.text;
        }

        const localDateTime = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Africa/Lagos",
          dateStyle: "full",
          timeStyle: "medium"
        }).format(new Date());

        const reportTitle = `# DepWatch Morning Report - ${repoName} - ${localDateTime}`;
        const fullReport = `${reportTitle}\n\n${atGlanceLine}\n\n${rawSummary}\n\n${codeTable}`;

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
      break;
    }

    await sleepMs(sleepDurationMs);
    cycleNumber++;
  }

  logNight("NIGHT END");
  try {
    const data = JSON.parse(fs.readFileSync(nightJsonPath, "utf8"));
    data.ended = true;
    fs.writeFileSync(nightJsonPath, JSON.stringify(data, null, 2));
  } catch {}
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  void main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
