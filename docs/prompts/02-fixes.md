# Prompt 02: fixes from review

1. Type-check build: in tsconfig.json set "noEmit": true and "allowImportingTsExtensions": true,
   include only src/**/*.ts and test/**/*.ts, exclude node_modules, .ref, workspaces, dist.
   Set the package.json "build" script to "tsc --noEmit". Delete dist/ and add dist/ to .gitignore.
2. BUG in src/scout/osv.ts: the fixed version must come from the affected range that CONTAINS the
   installed version, and must be greater than it. Today minimist 1.2.5 gets "0.2.4" (wrong, that is the
   0.x line). Expected: minimist 1.2.5 -> 1.2.6, lodash 4.17.15 -> 4.17.21. If no fixed version is newer,
   return null with reason "no fix available". Write a small semver compare helper (no new dependency)
   and add unit tests for both examples plus the "no fix" case.
3. Run `npm test` and `npm run build`. Both must pass. Never use npx or anything needing the network.
4. One git commit. Do not push.
