# DepWatch: an overnight dependency-security team that knows when to stop and ask a human

> In 2017 Equifax was breached through a known Apache Struts vulnerability (CVE-2017-5638). The patch had been out for about two months. Nobody had applied it.
>
> Most teams still find out about vulnerable dependencies the same way: a wall of alerts nobody has time to read. DepWatch works through that list overnight. By morning there are tested, SonarQube-checked draft PRs, plus an honest list of what still needs a human, and why.

🎬 **Demo video (under 3 min):** https://youtu.be/c_K3SnHazus

📊 **Morning Report page:** https://claude.ai/artifact/WjEe3MKyoELVn1CftJxWbV

Built for the **WeMakeDevs Night Shift** hackathon by **@theguynextd0r** (Lagos, Nigeria). DepWatch was **built with Tirion** and **runs on Omega**, on a laptop that runs on NEPA power.

---

## What the agents do

| Agent | Job | AI? |
|---|---|---|
| **Scout** | Clones each watched repo (always the default branch, reset clean), parses `package-lock.json`, queries the **OSV** database, works out direct vs. transitive dependencies (and the parent of each transitive one), checks whether the package is actually imported, and ranks findings by severity. | No. The facts come from code. |
| **Fixer (plan)** | Decides for each finding: **fixable**, or **needs a human**, with a reason (no fix published, transitive via `<parent>`, major version jump, a human closed the earlier PR). | No. These are rules. |
| **Fixer (apply)** | For each fixable direct dependency: branch → `npm install --ignore-scripts` → **run the repo's tests** → commit → push → **draft PR** → **wait for the SonarQube Cloud quality gate on that PR**. If the tests fail or the gate is red, it hands the finding back as *needs a human*, with the reason. | No. |
| **Reporter** | Writes the 3-sentence summary at the top of the **Morning Report**. The table under it is built by code, so the AI never states a version or a count. | Yes (Groq `openai/gpt-oss-120b`). |

The whole night is an **Omega workflow** (`input → scout_scan → fixer_plan → fixer_apply → reporter → output`). It is checkpointed after every superstep, so a crash or power cut resumes from the last saved step.

### Safety rules (enforced in code)
- Acts only on repos owned by the configured owner (`depwatch.config.json`). Any other owner is refused.
- **Draft PRs only.** Never pushes to the default branch, never uses `--force`.
- `npm install --ignore-scripts`, so dependency install scripts never run.
- Every command runs through `execFile` with an argument array: no shell strings and no command injection.
- Never reopens a PR that a human closed.
- Tokens are redacted from all logs. Keys live in `~/.depwatch.env` (mode 600), outside the repo.
- The test repos are deliberately vulnerable **labs** created for this project: [`depwatch-lab-api`](https://github.com/theguynextd0r/depwatch-lab-api), [`depwatch-lab-cli`](https://github.com/theguynextd0r/depwatch-lab-cli), [`depwatch-lab-web`](https://github.com/theguynextd0r/depwatch-lab-web). DepWatch **also watches itself**.

---

## How Tirion, SonarQube and Omega work together

```
Tirion ──builds──▶ DepWatch code ──every push──▶ SonarQube Cloud quality gate (main)
                                                      │ failed? findings fed back to Tirion → fixed → passed
Omega night loop ──▶ Scout ──▶ Fixer ──▶ draft PR ──▶ SonarQube PR gate ──▶ Fixer reads it
        ▲  checkpoint after every step                         red → "needs a human"
        └── crash / power cut → restart → RESUMED from superstep N
```

1. **Tirion built every line** from the prompts in [`docs/prompts/`](docs/prompts) (01 → 07). Each prompt is saved, so you can replay the build.
2. **SonarQube judged Tirion's work.** The quality gate on `main` failed twice during the build: a reliability bug (an unhandled promise), then an if/else with identical branches. Each time, the findings were pulled from the SonarQube API into [`docs/sonar-issues.md`](docs/sonar-issues.md) and handed to Tirion, which fixed them. The gate is now **Passed**.
3. **SonarQube also gates the agents.** Fixer won't call a fix "done" until SonarQube Cloud has analysed its PR. If the gate is red, the fix goes to a human with SonarQube's issue list.
4. **Omega makes it survive the night:** checkpointed workflow, per-package fix journal (`branch_created → installed → tested → pushed → pr_opened → gate_checked → done`), and a night loop that picks the same night back up after a restart.

---

## The real run (numbers from `runs/`)

| | |
|---|---|
| Unattended run | **2:49 PM → 8:51 PM WAT, 22 Dec 2026 (6h 02m)**, one process, never restarted ([`runs/six-hour-run-2026-12-22/night.log`](runs/six-hour-run-2026-12-22): `NIGHT START 13:49:11Z` … `NIGHT END 19:51:20Z`) |
| Cycles | **11** (one every 30 minutes) |
| Repos watched | 4 (3 labs + DepWatch itself) |
| Vulnerable packages found | **13** across the 3 labs: 9 direct (lodash, minimist, request · axios, node-fetch, semver · ejs, follow-redirects, ws) and 4 transitive (form-data, qs, tough-cookie, uuid, all pulled in by `request`) |
| Draft PRs open | **7**, each tested and SonarQube-gated ([lab-api](https://github.com/theguynextd0r/depwatch-lab-api/pulls) · [lab-cli](https://github.com/theguynextd0r/depwatch-lab-cli/pulls) · [lab-web](https://github.com/theguynextd0r/depwatch-lab-web/pulls)) |
| Needs a human | **6**: `request` (no safe in-place upgrade), its 4 transitive packages (fix the parent, not the child), and `axios` (a human closed the earlier PR, so DepWatch won't reopen it) |
| Duplicate PRs after the first cycle | **0**: later cycles skip work already done |
| Real interruption during the run | Around 5:30 PM the laptop slept. The same process woke up and carried on, with cycle 6 starting a few minutes late. |
| AI cost | Building with Tirion: about **$1.30** at list price on a free Gemini key. Agents: free Groq tier. |

### Pull-the-plug test
[`runs/pull-the-plug-test-2026-12-22/night-full.log`](runs/pull-the-plug-test-2026-12-22/night-full.log): the process was killed by closing its terminal while Fixer was waiting on the SonarQube gate for `node-fetch`. After a restart:

```
RESUMED night night-2026-12-22-1216
RESUMED night_depwatch-lab-cli_… from superstep 2, skipping completed: [input, scout_scan, fixer_plan]
FIXER node-fetch done        ← continued from the saved sub-step: no second push, no second PR
```

The first attempt at this test **failed**, and that was useful: restarts created a new night folder, and the clone was left on a fix branch. Both bugs were fixed (prompts 06 and 07) before the passing run above.

---

## Run it

```bash
# Node 22.18+, git, GitHub CLI (gh auth login)
git clone https://github.com/theguynextd0r/depwatch && cd depwatch && npm install
printf 'GROQ_API_KEY=%s\n' "<your key>" > ~/.depwatch.env && chmod 600 ~/.depwatch.env
# edit depwatch.config.json: owner + repos (only repos you own)

npm test && npm run build                            # tests + type-check
npm run scan -- --path test/fixtures/lab-api         # Scout only, no writes
set -a && . ~/.depwatch.env && set +a
node --import tsx src/cli/night.ts --hours 6 --every 30   # the night shift
```
Output goes to `runs/night-<date>/`: `night.log` (timestamped, UTC), and one folder per run with `checkpoint.json`, `fixes.json`, `effects.jsonl` and `morning-report.md`. Kill it at any point and run the same command again: it resumes.

---

## DepWatch vs. what already exists

| | Dependabot | Snyk | OSV-Scanner `fix` | **DepWatch** |
|---|---|---|---|---|
| Opens fix PRs | ✅ | ✅ | ✅ (local) | ✅ draft |
| Runs your tests before the PR | CI only | partly | ✅ | ✅ |
| **Code-quality gate (SonarQube) before calling it done** | ❌ | ❌ | ❌ | ✅ |
| Says *why* a human is needed | ❌ | partly | ❌ | ✅ |
| Respects a PR a human closed | partly | partly | n/a | ✅ |
| Survives a crash mid-fix without duplicates | n/a (hosted) | n/a (hosted) | ❌ | ✅ |
| Free, runs on your own machine | ✅ | paid tiers | ✅ | ✅ |

DepWatch doesn't claim to beat these tools. It is narrower: an overnight agent team with judgement, a quality gate and crash safety.

---

## Honest limits
- **Known flaw in the final Morning Report:** the "At a glance" vulnerable number counts security advisories, not packages (lab-cli: 29 advisories across 3 packages), and the AI still adds extra tables under its summary. The code-built table at the bottom of each report is the source of truth.
- **Tirion's built-in SonarQube checks (Vortex) need a paid Sonar plan**, so they weren't available on a free SonarQube Cloud org. DepWatch uses SonarQube Cloud's free PR analysis and Web API as the gate instead, and feeds SonarQube's findings back to Tirion by hand.
- **"Imported" is an import check, not reachability.** It tells you whether a package is `require`d or `import`ed, not whether the vulnerable function is called.
- **Fix versions come from OSV's data.** When advisories disagree, Fixer picks the highest fixed version in the same major line; anything else goes to a human.
- **npm only** (`package-lock.json` v2/v3).
- **The 6-hour run's AI summary was wrong.** Reading the Morning Report afterwards, we found the LLM had written "no outstanding issues" above a table that listed 3 PRs, and the "Imported" column was always "no". Both were fixed with Tirion the same evening: Scout now stores `imported`, and **code computes every number** (an "At a glance" line). The LLM writes only words, with no numbers. The corrected report is in [`runs/final-morning-report-2026-12-22`](runs/final-morning-report-2026-12-22). Lesson: never let an LLM count.
- **Omega warns "no durable tool journal".** DepWatch handles this with its own per-package journal (`fixes.json`), so a re-run tool call skips finished sub-steps.
- **Built on free model tiers.** Groq's free limit (8k tokens a minute) was too small for Tirion, and Gemini Flash was overloaded, so Tirion ran on **Gemini 3.5 Flash Lite**. Seven small prompts plus human review made up for the weaker model.
- **Power:** on submission day the laptop's battery was dead with no power to charge it, so the demo video was recorded on a phone from the evidence already in this repo (logs, PRs, SonarQube).
- **Power:** one apparent shutdown (the laptop slept) during the 6-hour run. The process survived and the log shows the gap. See the timeline above.

---

## For the judges

| Criterion | Evidence |
|---|---|
| **Use of Tirion + SonarQube (25)** | 7 build prompts in [`docs/prompts/`](docs/prompts). Commits authored by Tirion in the history. SonarQube gate failed → Tirion fixed → passed: [`docs/sonar-issues.md`](docs/sonar-issues.md), [SonarQube project](https://sonarcloud.io/project/overview?id=theguynextd0r_depwatch). SonarQube PR gates on each lab ([api](https://sonarcloud.io/project/overview?id=theguynextd0r_depwatch-lab-api), [cli](https://sonarcloud.io/project/overview?id=theguynextd0r_depwatch-lab-cli), [web](https://sonarcloud.io/project/overview?id=theguynextd0r_depwatch-lab-web)). |
| **Use of Omega (25)** | `defineWorkflow` with tool and agent steps ([`src/night/workflow.ts`](src/night/workflow.ts)). Checkpoint after every superstep and `runner.resume` ([`src/cli/night.ts`](src/cli/night.ts)). Pull-the-plug log ([`runs/pull-the-plug-test-2026-12-22`](runs/pull-the-plug-test-2026-12-22)). |
| **Tools working together (20)** | Diagram above. Omega runs Fixer → Fixer opens a PR → SonarQube gates it → Fixer reads the gate → red goes to a human. Tirion built it, and SonarQube's findings went back to Tirion. |
| **Would a real team leave it running? (20)** | Draft PRs only, owner allow-list, `--ignore-scripts`, `execFile`, token redaction, respects human-closed PRs, no duplicate PRs, 6 hours unattended through a laptop sleep. Morning Report: [`runs/final-morning-report-2026-12-22`](runs/final-morning-report-2026-12-22). |
| **Demo video (10)** | https://youtu.be/c_K3SnHazus (under 3 minutes): Tirion building → agents at work → pull the plug → resume. |

---

## AI tools used
- **Tirion** (main tool): wrote all the code, from prompts 01–07 (in `docs/prompts/`), plus three short Morning Report fixes typed straight into Tirion. Model: Gemini 3.5 Flash Lite; Groq GPT-OSS-120B was tried first.
- **Omega** (`@future-agi/omega-core`): the runtime; the Reporter uses Groq `openai/gpt-oss-120b`.
- **SonarQube Cloud**: the quality gate on `main` and on every Fixer PR.
- **Claude**: planning, writing the Tirion prompts, reviewing the code Tirion wrote (it found the resume and duplicate-PR bugs), and drafting this README and the video script.
- **AI text-to-speech**: video narration.
- **The Morning Report page** (link above) was made with Claude from the run's logs; DepWatch itself was built with Tirion.

Started during the hackathon (first commit 21 Dec 2026). No employer code, data or secrets.
