# Prompt 04a: real night loop + honest report + fix journal

1. src/cli/night.ts must keep running for --hours (default 6), starting a cycle every --every minutes (default 30).
   Between cycles log "SLEEP until <ISO time>" and sleep. Stop cleanly when the deadline passes.
   Write ONE night folder: runs/night-<YYYY-MM-DD-HHmm>/ containing night.log (every step of every cycle, ISO
   timestamp + timezone, one line each: CYCLE n START, RUN <runId> START, RESUMED..., STEP <name> done, SLEEP, CYCLE n END,
   NIGHT END) and the per-run folders inside it. On start, resume any unfinished run (as today), then continue the
   SAME night if its deadline has not passed (store the deadline in runs/night-*/night.json).
2. Morning report: the table and all numbers are built by CODE from the tool results (package, installed version,
   fixed version or "no fix available", direct/transitive, imported yes/no, decision, reason). The LLM only writes a
   3-sentence summary at the top and must not output versions. Pass today's real date and time in the input.
3. fixer_plan rules: transitive dependencies are "needs_human" with reason "comes in via <parent>; upgrade or replace
   <parent>". Packages with no fixed version: "needs_human", reason "no fix published". Major jumps: "needs_human".
4. Keep a per-run fix journal runs/.../fixes.json (atomic write): one entry per finding with status
   planned|done|needs_human. On resume, skip entries already done. Each effects.jsonl line has {"tool": "...", "at": ...}.
5. Tests: loop stops at deadline (use a fake clock, no real sleeping); report table uses only tool data; transitive and
   no-fix cases. npm test and npm run build pass. No npx, no network. One commit. Do not push.
