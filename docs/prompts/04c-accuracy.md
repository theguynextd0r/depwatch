# Prompt 04c: accuracy fixes found by reading a real Morning Report

Use the REAL fixture test/fixtures/lab-api (package.json, package-lock.json, src/index.js) in new tests.
1. Import check: also detect require("x"), require('x'), import x from "x", import "x", and subpaths ("x/sub").
   Expected for the fixture: lodash = imported, minimist = imported, request = not imported.
2. Direct vs transitive: direct = listed in packages[""].dependencies or devDependencies of package-lock.json.
   Everything else is transitive; record its parent (the direct dependency that requires it).
   Expected: lodash, minimist, request direct; form-data, qs, tough-cookie, uuid transitive via request.
3. Morning report: the findings table MUST be filled by code (one row per finding). The LLM gets only counts
   and writes a 3-sentence summary; never let it output tables, versions or check marks. Add a test that the
   report contains a row for each finding and that the LLM input contains no version numbers.
4. npm test + npm run build pass. No npx, no network. One commit. Do not push.
