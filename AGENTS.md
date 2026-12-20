# testpack

This repo holds the npm package `testpack-cli`, a command-line tool that tests an npm package before
publishing it by packing it, installing the packed version in a temporary project, and running a copy of the
package's tests against it. `src/` holds the code and `tests/` the Jest tests. See readme.md for the options.

- `npm test` compiles with `tsc` and runs the tests.
- `npm run testpack` runs testpack on itself.

## Prime directives

- Goals: succinct, elegant code that stays small when compiled or minified, uses system resources efficiently at run
  time, communicates intent clearly, is flexible and extensible, and above all is convenient for developers to use.
  When you see a more well-rounded solution, suggest it.
- This tool has users: keep its options and behavior backward-compatible unless the user approves a breaking change.
- To give reviewers a simpler diff, avoid unnecessary changes during tasks.
