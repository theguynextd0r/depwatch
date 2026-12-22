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
        instructions: "Write a short, honest Morning Report summarizing the scan and fix plan: fixed (or fixable), needs a human and why, and anything that failed. Use bullet points and be concise.",
        model: model.id,
        tools: []
      }, {
        input:
          "Write the Morning Report for repository {{input.repo}} (owner {{input.owner}}).\n" +
          "Fixable findings: {{nodes.fixer_plan.content.fixable}}\n" +
          "Needs human attention: {{nodes.fixer_plan.content.needsHuman}}."
      }),
      outputStep("final", { inputFrom: "nodes.reporter.content" })
    ]
  }).workflow;
}
