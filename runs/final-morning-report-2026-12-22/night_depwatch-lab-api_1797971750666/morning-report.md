# DepWatch Morning Report - depwatch-lab-api - Tuesday, 22 December 2026 at 21:36:08

**At a glance:** 13 vulnerable · 2 draft PRs open (tested + SonarQube-checked) · 5 need a human

**Summary**  
Two direct dependencies, minimist and lodash, have critical and high‑severity vulnerabilities and already have pull requests open to upgrade them. Five other packages require manual attention because they are transitive dependencies or involve major version jumps. No further automated fixes are pending at this time.  

**Findings Table**

| Package | Current Version | Fixed Version | Direct? | Imported? | Status | Reason | PR URL |
|--------|-----------------|---------------|---------|-----------|--------|--------|--------|
| minimist | 1.2.5 | 1.2.6 | Yes | Yes | PR opened | Critical severity, direct dependency, imported in source | https://github.com/theguynextd0r/depwatch-lab-api/pull/1 |
| lodash | 4.17.15 | 4.18.0 | Yes | Yes | PR opened | High severity, direct dependency, imported in source | https://github.com/theguynextd0r/depwatch-lab-api/pull/2 |
| form-data | 2.3.3 | – | No | No | Needs human review | Comes in via transitive dependency; upgrade or replace parent | – |
| request | 2.88.2 | – | Yes | No | Needs human review | Major version jump | – |
| qs | 6.5.6 | – | No | No | Needs human review | Comes in via transitive dependency; upgrade or replace parent | – |
| tough-cookie | 2.5.0 | – | No | No | Needs human review | Comes in via transitive dependency; upgrade or replace parent | – |
| uuid | 3.4.0 | – | No | No | Needs human review | Comes in via transitive dependency; upgrade or replace parent | – |

| Package | Installed | Fixed | Direct/Trans | Imported | Status | Reason | PR |
|---|---|---|---|---|---|---|---|
| minimist | 1.2.5 | 1.2.6 | direct | yes | done | PR already open (https://github.com/theguynextd0r/depwatch-lab-api/pull/1) | [PR](https://github.com/theguynextd0r/depwatch-lab-api/pull/1) |
| lodash | 4.17.15 | 4.18.0 | direct | yes | done | PR already open (https://github.com/theguynextd0r/depwatch-lab-api/pull/2) | [PR](https://github.com/theguynextd0r/depwatch-lab-api/pull/2) |
| form-data | 2.3.3 | none | transitive | no | needs_human | comes in via transitive dependency; upgrade or replace parent | - |
| request | 2.88.2 | none | direct | no | needs_human | Major version jump | - |
| qs | 6.5.6 | none | transitive | no | needs_human | comes in via transitive dependency; upgrade or replace parent | - |
| tough-cookie | 2.5.0 | none | transitive | no | needs_human | comes in via transitive dependency; upgrade or replace parent | - |
| uuid | 3.4.0 | none | transitive | no | needs_human | comes in via transitive dependency; upgrade or replace parent | - |
