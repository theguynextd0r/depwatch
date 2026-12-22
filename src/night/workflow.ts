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
        instructions: "Write 2 plain sentences, NO numbers at all, say which packages need a human and why, using the reasons given.",
        model: model.id,
        tools: []
      }, {
        input:
          "Fixable: {{nodes.fixer_plan.content.fixable}}\n" +
          "Needs human: {{nodes.fixer_plan.content.needsHuman}}\n" +
          "Fixer results: {{nodes.fixer_apply.content.results}}"
      }),
      outputStep("final", { inputFrom: "nodes.reporter.content" })
    ]
  }).workflow;
}
