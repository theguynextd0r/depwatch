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
        arguments: { repo: "{{input.repo}}", owner: "{{input.owner}}", fixable: "{{nodes.fixer_plan.content.fixable}}" }
      }),
      agentStep("reporter", {
        id: "reporter-agent",
        name: "Morning Report Writer",
        instructions: "Write a 3-sentence summary at the top. Do not output versions, tables, or check marks in the summary. The findings table and all numbers are built entirely by code from the tool results.",
        model: model.id,
        tools: []
      }, {
        input:
          "Write the Morning Report summary for repository {{input.repo}} (owner {{input.owner}}).\n" +
          "Current real date and time: {{input.now}}\n" +
          "Fixable count: {{nodes.fixer_plan.content.fixable.length}}\n" +
          "Needs human count: {{nodes.fixer_plan.content.needsHuman.length}}.\n" +
          "Fixer done count: {{nodes.fixer_apply.content.results.filter(r => r.status === 'done').length}}.\n" +
          "Fixer needs human count: {{nodes.fixer_apply.content.results.filter(r => r.status === 'needs_human').length}}.\n" +
          "Do not include any version numbers, tables, or check marks in your 3-sentence summary."
      }),
      outputStep("final", { inputFrom: "nodes.reporter.content" })
    ]
  }).workflow;
}
