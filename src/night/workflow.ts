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
      agentStep("reporter", {
        id: "reporter-agent",
        name: "Morning Report Writer",
        instructions: "Write a 3-sentence summary at the top. Do not output versions in the summary. The table and all numbers are built by code from the tool results.",
        model: model.id,
        tools: []
      }, {
        input:
          "Write the Morning Report summary for repository {{input.repo}} (owner {{input.owner}}).\n" +
          "Current real date and time: {{input.now}}\n" +
          "Fixable findings: {{nodes.fixer_plan.content.fixable}}\n" +
          "Needs human attention: {{nodes.fixer_plan.content.needsHuman}}."
      }),
      outputStep("final", { inputFrom: "nodes.reporter.content" })
    ]
  }).workflow;
}
