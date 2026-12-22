# DepWatch Morning Report - depwatch-lab-cli - Tuesday, 22 December 2026 at 21:36:31

**At a glance:** 29 vulnerable · 2 draft PRs open (tested + SonarQube-checked) · 1 need a human

Summary: Three vulnerable dependencies were identified in the project: axios 0.21.0, node-fetch 2.6.0, and semver 5.7.1. Automated fixes are available for all three, but only node-fetch and semver have pull requests already opened, while the axios update requires manual intervention because a prior PR was closed. The next steps are to close the open PRs after verification and to create a new PR for axios once the issue is resolved.

**Findings Table**

| Package      | Current Version | Fixed Version | Status        | Reason                                                                                           | PR URL |
|--------------|-----------------|---------------|---------------|--------------------------------------------------------------------------------------------------|--------|
| axios        | 0.21.0          | 0.33.0        | needs_human   | a human closed the earlier PR; not reopening                                                    | – |
| node-fetch   | 2.6.0           | 2.6.7         | done          | PR already open                                                                                 | https://github.com/theguynextd0r/depwatch-lab-cli/pull/3 |
| semver       | 5.7.1           | 5.7.3         | done          | PR already open                                                                                 | https://github.com/theguynextd0r/depwatch-lab-cli/pull/4 |

**Statistics**

- Total vulnerable packages: **3**  
- Packages with fixes available: **3**  
- Packages requiring human action: **1**  
- Packages with PRs already opened: **2**  

| Package | Installed | Fixed | Direct/Trans | Imported | Status | Reason | PR |
|---|---|---|---|---|---|---|---|
| axios | 0.21.0 | 0.33.0 | direct | yes | needs_human | a human closed the earlier PR; not reopening | - |
| node-fetch | 2.6.0 | 2.6.7 | direct | yes | done | PR already open (https://github.com/theguynextd0r/depwatch-lab-cli/pull/3) | [PR](https://github.com/theguynextd0r/depwatch-lab-cli/pull/3) |
| semver | 5.7.1 | 5.7.3 | direct | yes | done | PR already open (https://github.com/theguynextd0r/depwatch-lab-cli/pull/4) | [PR](https://github.com/theguynextd0r/depwatch-lab-cli/pull/4) |
