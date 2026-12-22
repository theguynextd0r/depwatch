# Prompt 03: Omega night shift (Scout -> Fixer -> Reporter), crash-safe

Use the npm package @future-agi/omega-core (installed). Reference recipe (read it first):
.ref/omega/examples/cookbook/39-crash-safe-workflow/index.mjs  (same APIs, but import from "@future-agi/omega-core").
Verified exports: AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry, agentStep, defineWorkflow,
inputStep, outputStep, tool, toolStep, EchoModelProvider, chatCompletionsModel.
Groq model: chatCompletionsModel({ id: "groq", baseUrl: "https://api.groq.com/openai/v1", apiKey: process.env.GROQ_API_KEY, model: "openai/gpt-oss-120b" }).
If GROQ_API_KEY is unset, use new EchoModelProvider() (tests always use Echo; no network in tests).

Build src/night/:
1. tools.ts: Omega tools.
   - "scout_scan" {repo}: git clone (or git pull) https://github.com/<owner>/<repo> into workspaces/<repo>, run the existing
     Scout (lockfile + OSV + import check + rank). Return ranked findings. For each package keep ONE finding whose
     fix is the HIGHEST fixed version across its advisories.
   - "fixer_plan" {repo, findings}: for now DRY RUN only (no git writes): classify each finding as "fixable"
     (fix exists) or "needs_human" (no fix, or major-version jump) with a one-line reason. Return {fixable, needsHuman}.
   Both tools append each call to runs/<runId>/effects.jsonl so tests can count calls.
2. workflow.ts: defineWorkflow steps: inputStep -> toolStep scout_scan -> toolStep fixer_plan -> agentStep "reporter"
   (Groq or Echo; instructions: write a short, honest Morning Report: fixed / needs a human and why / anything that failed)
   -> outputStep. Runner onEvent saves every "workflow.checkpointed" event to runs/<runId>/checkpoint.json atomically
   (write .tmp then rename) and appends a timestamped line to runs/<runId>/run.log via src/log.ts.
3. src/cli/night.ts: `npm run night -- --hours 6 --every 30`. Loop: one workflow run per repo per cycle. On start, if a
   runs/*/checkpoint.json exists whose run is not finished (runs/<runId>/done missing), RESUME it with runner.resume(...)
   first and log "RESUMED from superstep N, skipping completed: [...]". Write runs/<runId>/done when a run succeeds.
   Save each report to runs/<runId>/morning-report.md. Handle errors with main().catch(): log the error, exit code 1.
   Replace the old `void main()` in src/cli/scan.ts with the same .catch pattern.
4. depwatch.config.json repos: [{ "owner": "theguynextd0r", "name": "depwatch-lab-api" }]. Keep the owner safety check.
5. test/night.test.ts (Echo model, mocked scout so no network): a run completes; a run killed after scout_scan
   (simulate by saving a checkpoint, then resuming) does NOT call scout_scan again (count effects.jsonl).
6. npm test and npm run build must pass. Never use npx or the network yourself. One commit. Do not push.
