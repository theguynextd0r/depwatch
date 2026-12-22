# Prompt 04d: wire Fixer in, real resume, correct result reading (bugs found in code review)

1. src/night/workflow.ts: add toolStep("fixer_apply","fixer_apply",{arguments:{repo:"{{input.repo}}",owner:"{{input.owner}}",
   fixable:"{{nodes.fixer_plan.content.fixable}}"}}) between fixer_plan and reporter. Reporter input also gets the counts of
   fixer_apply results with status done / needs_human (counts only, no versions).
2. Omega's run result has NO "nodes" field. Add helper stepContent(result, nodeId) =
   result.steps.findLast(s => s.nodeId === nodeId)?.output?.content. Use it in night.ts for scout_scan, fixer_plan, fixer_apply.
3. RESUME BUG: before creating a new runId for a repo, look in the current night folder for a run folder of that repo
   that has checkpoint.json and no "done" file. If found, reuse that runId/runDir and call runner.resume. Only otherwise create a new run.
   Log "RESUMED <runId> from superstep N, skipping completed: [...]" to night.log.
4. createNightTools(runDir, logNight): tools write effects.jsonl and fixes.json inside runDir (the night folder), and log
   every Fixer sub-step to night.log ("FIXER <pkg> <sub-step> ...").
5. Fixer git hygiene, all via execFile args arrays (also replace execSync in scout_scan):
   default branch = output of `git -C <dir> symbolic-ref --short refs/remotes/origin/HEAD` minus "origin/" (fallback "master").
   Before each package: checkout default, `git pull --ff-only`, `git checkout -B <branch>`.
   After npm install: `git add package.json package-lock.json` and `git commit -m "DepWatch: bump <pkg> <from> -> <to>"`.
   gh pr create must pass --base <default>. After each package (pass or fail): `git checkout -f <default>`.
   Never use "main" as a literal. Gate polling max 5 minutes.
6. Tests (fake command runner, no network): the workflow calls fixer_apply; a commit happens before push; resume reuses
   the unfinished run folder instead of creating a new one. npm test + npm run build pass. One commit. Do not push.
