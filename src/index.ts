#!/usr/bin/env node
import parseArgs from 'minimist';
import {refineOptions, testPack} from './testpack';

// Originally --packagejson was --package.json; unfortunately minimist
// translates it to {"package":{"json":{...}}} not {"package.json":{...}}.
var aliases = {
  '?':"help", p:"packagejson", o:"test-folder", s:"test-script", v:"verbose",
  r:"replace-import", replace:"replace-import", R:"rmdir", '!':"nontest",
};
var args = parseArgs(process.argv.slice(2), {alias:aliases});
Object.keys(aliases).forEach(a => delete args[a]); // delete aliases

if (args.help) {
  console.log(`Usage: testpack [Options] [<Test patterns>]
  Attempts to verify that your npm package is set up properly by installing
  the packaged version in a special test folder with its own custom 
  package.json file, then running a copy of your unit tests against it.
    
  <Test patterns> are glob patterns used to recognize source files that are
  test-related and so should be copied to the new project. The default test
  patterns are \`test* *test.* *tests.* *test*/** tsconfig.json
  vitest.config.* vitest.*.config.* jest.config.*\`.
  Note: the glob package is used to match test patterns. It requires slash 
  (/) as the path separator even on Windows; backslashes escape "special" 
  characters such as braces.
  
  Options:
  --dirty
        The contents of the test folder are normally deleted at the start.
        This option skips the deletion step, potentially leaving extra files
        in the test folder (also: runs faster npm ci instead of npm install)
  --setup-command=command
        A setup command to run instead of \`npm install\` (your package is
        still installed afterward with \`npm install ________.tgz\` and 
        \`npm install\` is still used by the \`--install\` option.) To save
        time by skipping install when packages in the test folder are 
        already installed, use \`--dirty --setup-command=""\`.
  -p, --packagejson=key:value, --packagejson={...}
        Merges data into the new package.json file. If the new value is a 
        primitive, it overwrites the old value. If the old value is a 
        primitive, it is treated as an array. If both are arrays, they are
        concatenated. If either one is an object, they are merged in the 
        obvious way, recursively. For example:
          Old value: \`{"a":["hi"], "b":7, "c":[3], "x":{"D":4}}\`
          New value: \`{"a":1,"b":[8],"c":[4],"x":{"D":{"two":2},"E":5}}\`
          Out: \`{"a":1,"b":[7,8],"c":[3,4],"x":{"D":{"0":4,"two":2},"E":5}}\`
        You can use \`undefined\` to delete an existing value, e.g.
          --packagejson={testpack:undefined,repository:undefined}
  -o, --test-folder=path
        Path to test folder. Created if necessary.
  -r, --replace-import !pat1!pat2!
        Searches JS/TS test files for require/import/export filenames using
        regex pattern 1, replacing it with pattern 2. Instead of \`!\`s you are
        allowed to use any punctuation mark that doesn't appear in the 
        patterns. Pattern 2 can use $1 through $9 to re-emit captured 
        strings, and $P is replaced with your package's name. Replacements 
        only affect non-test files unless you add --replace-test-imports. 
        If this option is not used then the following default replacement 
        patterns are used:
          |\.\.?|$P| and |\.\.?([\/\\].*)|$P$1|
        Basically, \`.\` and \`..\` are replaced with the package name. UTF-8 
        encoding is assumed in test files, and the regex must match the whole 
        filename unless your regex uses \`^\` or \`$\`.
  --regex ext/regex/
        For the purpose of modifying import/require commands, files with the
        specified extension(s) are searched using this regular expression,
        and the first captured group is treated as a filename that may need 
        to be modified. For example, this built-in regex is used to match
        require commands that use double quotes:
          --regex js/require\s*\(\s*"((?:[^\\"]|\\.)*)"/
        You can specify multiple extensions separated by commas: \`js,mjs\`
  -R, --rmdir
        Remove entire test folder when done (by default, only the contents
        of node_modules and the tgz from \`npm pack\` is deleted.)
  --delete-on-fail
        Delete the test folder & tgz even when tests fail.
  -s, --test-script=name
        Name of test script to run with \`npm run\` (default: \`test\`).
  --install package
        Runs \`npm install --save-dev package\` in the test project.
  --keep package
        Prevents removal of package(s) from dependencies or devDependencies.
  --prepacked
        Skips running \`npm pack\` but installs the .tgz file it normally
        produces (name-version.tgz). This option also prevents the deletion 
        of the tar.gz file on exit.
  --prepacked=file
        Skips running \`npm pack\` and installs the specified file.
  --show-json
        Shows the JSON equivalent of the specified arguments, then quits.
        You can put these settings in a "testpack" section of package.json.
  -!, --nontest pattern
        Ignores the specified files (glob pattern) when searching for tests.
  --notify
        Shows a desktop notification, and rings the terminal's bell, when
        testpack finishes, whether the tests passed or failed. (On Linux,
        this requires the \`notify-send\` command.)
  --pause
        After the tests pass, waits for you to press Enter. This way, a
        command that follows testpack and needs your attention, such as
        \`npm publish\`, doesn't start until you are there. Has no effect if
        the tests fail or if the input is not a terminal (e.g. in CI).
  -v, --verbose
        Emits more text describing what testpack is doing.
  --workspaces, --workspaces=name1,name2
        Tests packages of an npm workspaces monorepo (run testpack in its
        root folder). \`--workspaces\` alone chooses all non-private
        workspaces listed by "workspaces" in package.json. testpack runs
        \`npm pack -w name\` for each one, derives the test package.json
        from the root package.json, adds "overrides" that map each packed
        package to its .tgz file (so that packages depending on each other
        get the packed versions, even unpublished ones) and installs all
        the .tgz files together. Test files are found from the root folder.
        In replace-import, $P is the name of the workspace that contains
        the importing file.
  --map-source=src:dist/esm
        Maps source folders (relative to the package root, or to each
        workspace root) to folders in the published package; separate
        pairs with commas. A relative import that lands inside a mapped
        source folder of a packed package becomes a relative path to the
        published file, e.g. \`./foo.js\` in src/foo.test.ts becomes
        \`../node_modules/pkg/dist/esm/foo.js\`. This bypasses the
        "exports" map of package.json (but fails if "files" omits the
        file). Extensions .ts .tsx .mts .cts become .js .js .mjs .cjs.
        This option takes precedence over --replace-import.
  --variants={name1:{...},name2:{...}}
        Installs once, then runs the tests once per variant. A variant is
        an object of options merged over the other options: test-files,
        nontest, replace-import, replace-test-imports, regex, map-source,
        test-script, verbose. For each variant, testpack replaces the
        previous variant's test files with fresh copies, transforms their
        imports and runs the test script with the environment variable
        TESTPACK_VARIANT set to the variant's name. It shows each
        variant's result and duration, and fails if any variant fails.
        Example in package.json, to test ESM and CommonJS builds:
          "variants": { "esm": { "map-source": { "src": "dist/esm" } },
            "cjs": { "map-source": { "src": "dist/cjs" },
                     "test-files": ["src/core.test.ts"] } }
  `);
} else if (args['show-json']) {
  delete args['show-json'];
  console.log(JSON.stringify({ testpack: refineOptions(args) }, undefined, 2));
} else {
  try {
    var opts = refineOptions(args);
    var result = testPack(opts);
    process.exit(result.status);
  } catch(err) {
    console.log("*** ERROR ***");
    console.log(err);
    process.exit(-1);
  }
}
