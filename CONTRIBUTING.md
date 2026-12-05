# Contributing

Use Node.js 24+. Runtime code has no third-party dependencies.

1. Create a focused branch.
2. Run `npm run check`.
3. For UI changes, install development dependencies and run `npm run test:e2e`.
4. For numerical changes, provide an independent analytic value, deterministic fixture or conservation check. Do not only compare an implementation with itself.
5. Describe the user-visible behavior, validation and model assumptions in your PR.

Do not commit databases, exports with personal notes, node_modules or test-results. Keep public example data synthetic. Changes that alter random streams or numerical conventions should update ENGINE_VERSION and document reproducibility implications.
