# floorfit

- Nothing personal in committed files: no names, addresses, household details, or furniture from a real home. A real house's file lives outside this repo.
- Examples and test fixtures use synthetic values ("123 Main St", made-up furniture).
- JavaScript for Node 20, no runtime dependencies. `engine.js` and `viewer.js` are classic scripts (no ES modules) so the built HTML works from file://. Keep `engine.js` free of the DOM.
- A new rule kind goes in `RULES` in `engine.js`, in the schema's `kind` enum, in `docs/house-format.md`, and in `test/rules.test.js` with a passing and a failing case.
- Before a commit, run `node --test`, and run it again with `FLOORFIT_DENYLIST` set to the deny-list file so the privacy test runs instead of skipping.
