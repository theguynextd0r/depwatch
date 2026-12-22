import {
  defineWorkflow,
  inputStep,
  toolStep,
  agentStep,
  outputStep
} from "@future-agi/omega-core";

export function createNightWorkflow(model: any) {
  return defineWorkflow({
    id: "omega-night-shift",
    name: "Omega Night Shift Scout & Fixer",
    steps: [
      inputStep(),
      toolStep("scout_scan", "scout_scan", {
        arguments: { repo: "{{input.repo}}", owner: "{{input.owner}}" }
      }),
      toolStep("fixer_plan", "fixer_plan", {
        arguments: { repo: "{{input.repo}}", findings: "{{nodes.scout_scan.content.findings}}" }
      }),
      toolStep("fixer_apply", "fixer_apply", {
        arguments: { repo: "{{input.repo}}", owner: "{{input.owner}}", fixable: "{{nodes.fixer_plan.content.fixable}}", needsHumanPlanCount: "{{nodes.fixer_plan.content.needsHumanCount}}" }
      }),
      agentStep("reporter", {
        id: "reporter-agent",
        name: "Morning Report Writer",
        instructions: "Write 3 plain sentences using only these numbers, never contradict them.",
        model: model.id,
        tools: []
      }, {
        input:
          "Vulnerable packages: {{nodes.fixer_plan.content.findings?.length || (nodes.fixer_plan.content.fixableCount + nodes.fixer_plan.content.needsHumanCount)}}\n" +
          "Draft PRs open (tested + SonarQube-checked): {{nodes.fixer_apply.content.openPrCount}}\n" +
          "Need a human: {{nodes.fixer_apply.content.totalNeedsHuman}}\n" +
          "Run time: {{input.now}}"
      }),
      outputStep("final", { inputFrom: "nodes.reporter.content" })
    ]
  }).workflow;
}
