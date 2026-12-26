// Install:
// npm install --global jest babel-core typescript ts-jest
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as tp from "..";

test('refineOptions 1', () => {
  var args = { 
    "test-files": "*test*",
    packagejson: 'five:5',
    'replace-import': ['#foo/(.*)#bar/$1#', '/a/b/'],
    regex: ['java/import\\s*(.*);/'],
    install: ['fs-extra'],
    keep: ['jquery', 'lodash'],
    nontest: ['*testpack.ts', 'foodForTest.js'],
  };
  var opts = tp.refineOptions(args);
  
  expect(opts).toEqual({
    'test-files': ["*test*"],
    'packagejson': 'five:5',
    'replace-import': ['#foo/(.*)#bar/$1#', '/a/b/'],
    "regex": [{
      "exts": [ "java" ],
      "regex": "import\\s*(.*);"
    }],
    install: ['fs-extra'],
    keep: ['jquery', 'lodash'],
    nontest: ['*testpack.ts', 'foodForTest.js'],
  });
});
  
test('refineOptions 2', () => {
  var args = { _: [ '*test*' ],
    packagejson: [
      'five:5',
      'scripts:{test:\'jest\'}',
      "{'house':{'attic':undefined,'garage':['powertools']}}",
      '{ "house": { "attic": { "clean": true } } }',
    ],
    'test-folder': '../packtest',
    'replace-import': '#foo/(.*)#bar/$1#',
    regex: 'cs#using\\s*(.*);#',
    rmdir: true,
    'test-script': 'packtest',
    install: 'fs-extra',
    keep: 'jquery',
    prepacked: 'foo.tgz',
    nontest: '*testpack.ts',
    verbose: true
  };
  var opts = tp.refineOptions(args);
  
  expect(opts).toEqual({
    "test-files": ["*test*"],
    "packagejson": [
      'five:5',
      'scripts:{test:\'jest\'}',
      "{'house':{'attic':undefined,'garage':['powertools']}}",
      '{ "house": { "attic": { "clean": true } } }',
    ],
    "replace-import": ["#foo/(.*)#bar/$1#"],
    "regex": [{
      "exts": [ "cs" ],
      "regex": "using\\s*(.*);"
    }],
    "test-folder": "../packtest",
    "rmdir": true,
    "test-script": "packtest",
    "install": ["fs-extra"],
    "keep": ["jquery"],
    "prepacked": "foo.tgz",
    "nontest": ["*testpack.ts"],
    "verbose": true,
  });
});

test('refineOptions error handling', () => {
  expect(() => tp.refineOptions({ packagejson: 'garbage' })).toThrow(/packagejson/);
  expect(() => tp.refineOptions({ packagejson: '7' })).toThrow(/packagejson/);
  expect(() => tp.refineOptions({ packagejson: '{two:2}' })).not.toThrow();
  expect(() => tp.refineOptions({ packagejson: 123 })).toThrow(/packagejson.*object/);
  expect(() => tp.refineOptions({ packagejson: [123] })).toThrow(/packagejson.*object/);
  expect(() => tp.refineOptions({ packagejson: [{ two: 2 }] })).not.toThrow();
  expect(() => tp.refineOptions({ 'test-files': 123 })).toThrow(/test-files/);
  expect(() => tp.refineOptions({ 'nontest': [123] })).toThrow(/nontest/);
  expect(() => tp.refineOptions({ 'packagejson-file': {two:2} })).toThrow(/packagejson-file/);
  expect(() => tp.refineOptions({ 'replace-import': 123 })).toThrow(/replace-import/);
  expect(() => tp.refineOptions({ 'replace-import': '!invalid!' })).toThrow(/replace-import/);
  expect(() => tp.refineOptions({ 'regex': 123 })).toThrow(/regex/);
  expect(() => tp.refineOptions({
    'regex': [{
      "exts": ["java"], "regex": "import\\s*(.*);"
    }]
  })).not.toThrow();
  expect(() => tp.refineOptions({ 'regex': [{"exts": ["java"]}] })).toThrow(/regex/);
  expect(() => tp.refineOptions({ 'regex': [{"exts":123,"regex":""}] })).toThrow(/array of string/);
  expect(() => tp.refineOptions({ 'regex': [{"exts":["x"],"regex":123}] })).toThrow(/regex/);
  expect(() => tp.refineOptions({ 'install': 123 })).toThrow(/install/);
  expect(() => tp.refineOptions({ 'install': ['foo',123] })).toThrow(/install/);
  expect(() => tp.refineOptions({ 'keep': ['foo',123] })).toThrow(/keep/);
  expect(() => tp.refineOptions({ 'test-folder': ['foo'] })).toThrow(/test-folder/);
  expect(() => tp.refineOptions({ 'rmdir': 'maybe' })).toThrow(/rmdir/);
  expect(() => tp.refineOptions({ 'dirty': 'sure!' })).toThrow(/dirty/);
  expect(() => tp.refineOptions({ 'test-script': [] })).toThrow(/test-script/);
  expect(() => tp.refineOptions({ 'prepacked': ['blah'] })).toThrow(/prepacked/);
  expect(() => tp.refineOptions({ 'delete-on-fail': 'YES' })).toThrow(/delete-on-fail/);
  expect(() => tp.refineOptions({ 'workspaces': 123 })).toThrow(/workspaces/);
  expect(() => tp.refineOptions({ 'map-source': 'src' })).toThrow(/map-source/);
  expect(() => tp.refineOptions({ 'map-source': { src: 5 } })).toThrow(/map-source/);
  expect(() => tp.refineOptions({ 'variants': 'esm:5' })).toThrow(/variant esm/);
  expect(() => tp.refineOptions({ 'variants': ['esm'] })).toThrow(/variants/);
  expect(() => tp.refineOptions({ 'variants': {} })).toThrow(/variants/);
  expect(() => tp.refineOptions({ 'variants': { esm: { rmdir: true } } })).toThrow(/esm.*rmdir/);
  expect(() => tp.refineOptions({ 'variants': { cjs: { 'test-script': 5 } } })).toThrow(/cjs.*test-script/);
});

test('refineOptions with workspaces, map-source and variants', () => {
  expect(tp.refineOptions({ workspaces: true })).toMatchObject({ workspaces: true });
  expect(tp.refineOptions({ workspaces: 'a,@s/b' })).toMatchObject({ workspaces: ['a', '@s/b'] });
  expect(tp.refineOptions({ 'map-source': ['src:dist/esm,lib:dist/lib', 'x:.'] })).toMatchObject({
    'map-source': { src: 'dist/esm', lib: 'dist/lib', x: '.' } });
  expect(tp.refineOptions({ 'map-source': { src: 'dist/cjs' } })).toMatchObject({
    'map-source': { src: 'dist/cjs' } });
  var opts = tp.refineOptions({ variants:
    "esm: {}, cjs: {'map-source': 'src:dist/cjs', 'test-files': '*.test.ts', 'test-script': 'test:cjs'}" });
  expect(opts.variants).toEqual({ esm: {},
    cjs: { 'map-source': { src: 'dist/cjs' }, 'test-files': ['*.test.ts'], 'test-script': 'test:cjs' } });
});

test('readPackageJson', () => {
  expect(tp.readPackageJson()).toHaveProperty('devDependencies');
});

test('combineOptions', () => {
  expect(tp.combineOptions(
    { testpack: { packagejson: {two:2}, verbose:false } },
                { packagejson: {five:5},
                  "test-files": tp.defaultTestPatterns })).
        toEqual({ packagejson: {five:5}, verbose: false,
                  "test-files": tp.defaultTestPatterns });
});

test('combineOptions: test-files in package.json beat the default test patterns', () => {
  var pkg = { testpack: { 'test-files': ['src/*.test.ts'] } };
  expect(tp.combineOptions(pkg, tp.refineOptions({ _: [] }))['test-files']).toEqual(['src/*.test.ts']);
  expect(tp.combineOptions(pkg, tp.refineOptions({ _: ['*.spec.js'] }))['test-files']).toEqual(['*.spec.js']);
});

test('merge', () => {
  expect(tp.merge(
    {"a":["hi"], "b":7,    "c":[3],  "x":{"D":4}}, 
    {"a":1,      "b":[8],  "c":[4],  "x":{"D":{"two":2},"E":5}})).toEqual(
      {"a":1,    "b":[7,8],"c":[3,4],"x":{"D":{"0":4,"two":2},"E":5}}
  );
});

test('transformPackageJson', () => {
  var pkg = { 
    "name": "foo", 
    "version": "1.0.0",
    "dependencies": {"etc": "1.0.0", "jest": "^23.0.0", "kept": "1.0.0"},
    "devDependencies": {"mocha": "^3.0.0", "who-cares": "whatevs"},
    "whatever": true,
    "house": { "attic": { "worthless": true, "garbage": true }, 
               "garage": [ "car", "bike" ] }
  } as tp.PackageJson;
  pkg = tp.transformPackageJson(pkg, { 
    "test-files": tp.defaultTestPatterns,
    "packagejson": [
      { two:2 }, 
      // Delete house.attic, then add new stuff in a separate command
      { "house": { "attic": undefined, "garage": ["power tools"] } },
      { "house": { "attic": { "clean": true } },
        "testpack": undefined,
        "whatever": undefined
      }
    ],
    "keep": ['kept']
  });
  expect(pkg).toEqual({
    "name": "foo-test", 
    "version": "1.0.0",
    "dependencies": {"jest": "^23.0.0", "kept": "1.0.0"},
    "devDependencies": {"mocha": "^3.0.0"},
    "two": 2,
    "whatever": undefined,
    "house": { "attic": { "clean": true }, 
               "garage": [ "car", "bike", "power tools" ] },
    "testpack": undefined,
  });
});

test('transformPackageJson keeps vitest and adds overrides in workspace mode', () => {
  var pkg = { name: "root", workspaces: ["packages/*"], overrides: { "foo": "1.0.0" },
    devDependencies: { "vitest": "^5.0.0", "@vitest/coverage-v8": "^5.0.0", "vite": "^8.0.0" } } as tp.PackageJson;
  var overrides = tp.getOverrides([
    { dir: 'packages/a', pkg: { name: '@s/a' }, tgz: 's-a-0.1.0.tgz' },
    { dir: 'packages/b', pkg: { name: 'b' }, tgz: 'b-1.0.0.tgz' },
  ], path.join('..', 'repo'));
  expect(overrides).toEqual({ '@s/a': 'file:../repo/s-a-0.1.0.tgz', 'b': 'file:../repo/b-1.0.0.tgz' });
  var result = tp.transformPackageJson(pkg, { 'test-files': [] }, overrides);
  expect(result.devDependencies).toEqual({ "vitest": "^5.0.0", "@vitest/coverage-v8": "^5.0.0" });
  expect(result.overrides).toEqual(Object.assign({ "foo": "1.0.0" }, overrides));
  expect(result.workspaces).toBeUndefined();
  expect(tp.transformPackageJson(pkg, { 'test-files': [] }).workspaces).toEqual(["packages/*"]);
});

test('findWorkspaces', () => {
  var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'testpack-'));
  var cwd = process.cwd();
  writeJson('packages/a/package.json', { name: 'a' });
  writeJson('packages/b/package.json', { name: '@s/b' });
  writeJson('packages/p/package.json', { name: 'p', private: true });
  writeJson('other/package.json', { name: 'other' });
  process.chdir(dir);
  try {
    var root = { workspaces: ['packages/*', 'other'] };
    expect(tp.findWorkspaces(root, true).map(ws => ws.dir).sort()).toEqual(['other', 'packages/a', 'packages/b']);
    expect(tp.findWorkspaces(root, ['@s/b', 'p']).map(ws => ws.pkg.name).sort()).toEqual(['@s/b', 'p']);
    expect(() => tp.findWorkspaces(root, ['a', 'zz'])).toThrow(/zz/);
    expect(() => tp.findWorkspaces({}, true)).toThrow(/workspaces/);
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  }

  function writeJson(file: string, json: any) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), JSON.stringify(json));
  }
});

test('getTestFiles', () => {
  var tf = tp.getTestFiles({ 
    'test-files': tp.defaultTestPatterns, 
    nontest: [ "dist/*", "*.tgz" ], 
    "test-folder": "-" }, '.');
  expect(tf.sort()).toEqual([
    'tests/integration.test.ts', 'tests/notify.test.ts', 'tests/unit.test.ts', 'tsconfig.json'
  ]);
});

test('transformImportsCore', () => {
  // Ideally our regexes would detect and ignore strings, but it's hard.
  // The \t characters ensure that this code isn't changed during 
  // the Dress Rehearsal, when we're running testpack on this code.
  var lines = [
    "var fs = require\t('fs')",
    "var bar = require\t('./bar'), baz = require(\t'../baz')",
    'import * as foo from\t"."',
    'import * as foot from\t"./foo-test"',
    'var data = require\t("./__test__/file.xml")',
    'var data = require\t(".\\src\\file.xml")',
    "the_end"
  ];
  var opts = {'test-files': tp.defaultTestPatterns};
  var helper = new tp.ImportTransformer(opts, "mypackage");
  var matchers = helper.getMatchersFor("example.js");
  expect(matchers.length).toBeGreaterThan(1);
  helper.transformImportsCore(lines, matchers);
  expect(lines).toEqual([
    "var fs = require\t('fs')",
    "var bar = require\t('mypackage/bar'), baz = require(\t'mypackage/baz')",
    'import * as foo from\t"mypackage"',
    'import * as foot from\t"./foo-test"',
    'var data = require\t("./__test__/file.xml")',
    'var data = require\t("mypackage\\src\\file.xml")',
    "the_end"
  ]);
});

test('getNameWithoutSlash', () => {
  var pkg = { 
    "name": "@my-scoped/package", 
    "version": "1.0.0",
    "dependencies": {"etc": "1.0.0"}
  } as tp.PackageJson;
  expect(tp.getNameWithoutSlash(pkg)).toEqual("my-scoped-package");
});

// As in 'transformImportsCore', \t keeps the Dress Rehearsal from changing these strings
test('default import regexes match each import form exactly once', () => {
  var forms = [
    "import\t'./a'", 'import\t"./a"', "import\t('./a')", 'await import (\t"./a")',
    "export * from\t'./a'", 'export {x} from\t"./a"', "import * as x from\t'./a'", 'require\t("./a")',
  ];
  for (var form of forms) {
    var matches = tp.ImportTransformer.defaultRegexes.map(m => form.match(m.regex)).filter(m => m);
    expect([form, matches.length, matches[0]![1]]).toEqual([form, 1, './a']);
  }
  var lines = ["import\t'./a'; const b = import\t('./b'); export * from\t'./c'", "import\t'.'"];
  var helper = new tp.ImportTransformer({ 'test-files': tp.defaultTestPatterns }, 'pkg');
  helper.transformImportsCore(lines, helper.getMatchersFor('x.ts'));
  expect(lines).toEqual(["import\t'pkg/a'; const b = import\t('pkg/b'); export * from\t'pkg/c'", "import\t'pkg'"]);
});

test('ImportTransformer with workspaces and map-source', () => {
  var packages = [
    { dir: 'packages/core', pkg: { name: '@x/core' } },
    { dir: 'packages/core-ext', pkg: { name: 'core-ext' } },
  ];
  var opts = tp.refineOptions({ 'map-source': 'src:dist/esm', 'test-files': ['packages/*/src/*.test.ts', 'kit/**'] });
  var helper = new tp.ImportTransformer(opts, 'root', packages,
    ['packages/core/src/a.test.ts', 'packages/core/src/data.json', 'kit/helper.ts']);
  var lines = [
    "import {a} from\t'./a.js'",
    "import {b} from\t'./sub/b.tsx'",
    "import {c} from\t'../src/c.mts'",
    "import {d} from\t'./d.cts'",
    "import {e} from\t'../../core-ext/src/e'",
    "import {h} from\t'../../../kit/helper.js'",
    "import {t} from\t'./a.test.js'",
    "import data from\t'./data.json'",
    "import {r} from\t'../readme.js'",
    "import {x} from\t'external'",
  ];
  helper.transformImportsCore(lines, helper.getMatchersFor('a.test.ts'), 'packages/core/src/a.test.ts');
  expect(lines).toEqual([
    "import {a} from\t'../../../node_modules/@x/core/dist/esm/a.js'",
    "import {b} from\t'../../../node_modules/@x/core/dist/esm/sub/b.js'",
    "import {c} from\t'../../../node_modules/@x/core/dist/esm/c.mjs'",
    "import {d} from\t'../../../node_modules/@x/core/dist/esm/d.cjs'",
    "import {e} from\t'../../../node_modules/core-ext/dist/esm/e'",
    "import {h} from\t'../../../kit/helper.js'",
    "import {t} from\t'./a.test.js'",
    "import data from\t'./data.json'",
    "import {r} from\t'@x/core/readme.js'",
    "import {x} from\t'external'",
  ]);

  // Outside packages, $P falls back to the name given to the constructor
  lines = ["import {u} from\t'./util.js'"];
  helper.transformImportsCore(lines, helper.getMatchersFor('helper.ts'), 'kit/helper.ts');
  expect(lines).toEqual(["import {u} from\t'root/util.js'"]);

  // Without workspaces, the root package (dir '.') is packed, and $P is its full name
  helper = new tp.ImportTransformer(opts, 's-p', [{ dir: '.', pkg: { name: '@s/p' } }]);
  lines = ["import {f} from\t'../src/f.ts'", "import * as p from\t'..'"];
  helper.transformImportsCore(lines, helper.getMatchersFor('x.test.ts'), 'tests/x.test.ts');
  expect(lines).toEqual(["import {f} from\t'../node_modules/@s/p/dist/esm/f.js'", "import * as p from\t'@s/p'"]);
});

test('ImportTransformer: review findings F1-F4', () => {
  var packages = [{ dir: 'packages/core', pkg: { name: '@x/core' } }];
  // F1: backslashes in map-source become slashes
  var opts = tp.refineOptions({ 'map-source': { 'src\\lib': 'dist\\cjs' }, 'test-files': ['tests/**', 'kit/**'] });
  expect(opts['map-source']).toEqual({ 'src/lib': 'dist/cjs' });
  // F2: a folder import refers to a copied index file; F3: a copied .json file is not the .js module
  var helper = new tp.ImportTransformer(opts, 'root', packages,
    ['tests/run.ts', 'kit/index.ts', 'packages/core/src/lib/x.json']);
  var lines = [
    "import kit from\t'../kit'",
    "import {x} from\t'../packages/core/src/lib/x.js'",
    // F4: an import left unchanged does not stop the scan of the rest of the line
    "import\t'external'; const y = import(\t'../packages/core/src/lib/y.js');",
  ];
  helper.transformImportsCore(lines, helper.getMatchersFor('run.ts'), 'tests/run.ts');
  expect(lines).toEqual([
    "import kit from\t'../kit'",
    "import {x} from\t'../node_modules/@x/core/dist/cjs/x.js'",
    "import\t'external'; const y = import(\t'../node_modules/@x/core/dist/cjs/y.js');",
  ]);
});

test('isFolderOrAncestor protects the current folder and its ancestors', () => {
  var cwd = process.cwd();
  expect(tp.isFolderOrAncestor('.', cwd)).toBe(true);
  expect(tp.isFolderOrAncestor('..', cwd)).toBe(true);
  expect(tp.isFolderOrAncestor(path.parse(cwd).root, cwd)).toBe(true);
  expect(tp.isFolderOrAncestor('../x-testpack', cwd)).toBe(false);
  expect(tp.isFolderOrAncestor('sub', cwd)).toBe(false);
});
