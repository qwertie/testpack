#!/usr/bin/env node
import * as fs from 'fs';
import * as path from 'path';
import * as process from 'process';
import * as glob from 'glob';
import {run, runAndThrowOnFail, expect, canPause, pause} from './misc';
import { SpawnSyncReturns, execSync } from 'child_process';
import { Options, combineOptions } from './options';
import { PackageJson, Workspace, readPackageJson, getNameWithoutSlash, findWorkspaces, runNpmPack,
  transformPackageJson, getOverrides } from './packing';
import { ImportTransformer } from './imports';
import { notify } from './notify';

export * from './options';
export * from './packing';
export * from './imports';
export * from './notify';

/**
 * Implements the testpack command-line tool.
 * @param opts Options
 */
export function testPack(opts: Options): SpawnSyncReturns<Buffer>
{
  var pkg: PackageJson = {}, passed = false;
  try {
    // Uses chdir to parent directory if necessary to find package.json
    pkg = readPackageJson(opts['packagejson-file']);
    opts = combineOptions(pkg, opts);
    if (opts.verbose)
      console.log(`============ testpack options: ${JSON.stringify(opts,null,2)}`);
    var result = testPackCore(pkg, opts);
    passed = result.status === 0;
    return result;
  } finally {
    var willPause = passed && opts.pause && canPause();
    if (opts.notify)
      notify(`testpack ${passed ? 'passed' : 'FAILED'}`,
        `${pkg.name || 'The package'} ${passed ? 'is ready to publish' : 'is not ready to publish'}` +
        (willPause ? '. Press Enter in the terminal to continue.' : ''));
    if (willPause)
      pause();
  }
}

/** Does the work of testPack, given the options combined with those in package.json */
function testPackCore(pkg: PackageJson, opts: Options): SpawnSyncReturns<Buffer>
{
  var pkgName = getNameWithoutSlash(pkg);
  var testFolder = opts["test-folder"] || path.join('..', pkgName + '-testpack');

  // Since we plan to delete the test folder, let's make sure it's not the
  // current folder or its parent folder.
  if (isFolderOrAncestor(testFolder, process.cwd())) {
    console.log("Whoa there, buddy! Don't you know I start by destroying the test folder?");
    throw new Error("The test folder is set to this folder or its parent!");
  }

  expect(!opts.workspaces || typeof opts.prepacked !== 'string', "prepacked=file can't be used with workspaces");
  var packages: Workspace[] = opts.workspaces ? findWorkspaces(pkg, opts.workspaces) : [{ dir: '.', pkg }];
  var tgzNames = packAll(packages, opts);

  var rootDir = path.relative(testFolder, '.'); // path of this (the root) folder from the test folder
  pkg = transformPackageJson(pkg, opts, opts.workspaces ? getOverrides(packages, rootDir) : undefined);
  prepareTestFolder(testFolder, opts);

  var success = false;
  try {
    installTestProject(testFolder, pkg, opts, tgzNames.map(tgz => path.join(rootDir, tgz)));
    opts["test-folder"] = testFolder; // set after writing package.json, which stores opts
    var result = runVariants(opts, pkgName, packages, tgzNames);
    success = result.status === 0;
    if (success && opts.verbose)
      console.log(`============ testpack: test script(s) appeared to succeed`);
    return result;
  }
  finally
  {
    if (success || opts["delete-on-fail"])
      cleanUp(testFolder, tgzNames, opts);
  }
}

/** Runs `npm pack` for each package (unless opts.prepacked is set) and gets the .tgz file names.
 *  If packing fails, deletes the .tgz files made so far if opts['delete-on-fail'] is set. */
function packAll(packages: Workspace[], opts: Options) {
  var tgzNames: string[] = [];
  try {
    for (var p of packages) {
      if (!p.pkg.files || !Array.isArray(p.pkg.files)) {
        console.log(`========== testpack WARNING: no "files" section in ${path.join(p.dir, 'package.json')}!`);
        console.log(`==========   Without it you may add files to your package accidentally`);
      }
      console.log(`========== testpack: running npm pack` + (p.dir !== '.' ? ` in ${p.dir}` : ''));
      tgzNames.push(p.tgz = runNpmPack(p.pkg, opts, p.dir));
    }
  } catch (e) {
    if (opts["delete-on-fail"])
      deleteTarballs(tgzNames, opts);
    throw e;
  }
  return tgzNames;
}

/** Creates the test folder, or deletes its contents unless opts.dirty is set */
function prepareTestFolder(testFolder: string, opts: Options) {
  console.log(`========== testpack: preparing test folder: ${testFolder}`);
  if (!opts.dirty && fs.existsSync(testFolder)) {
    if (opts.verbose)
      console.log(`============ testpack: deleting contents of ${testFolder}`);
    for (var file of fs.readdirSync(testFolder))
      removeTree(path.join(testFolder, file));
  }
  fs.mkdirSync(testFolder, {recursive: true});
}

/** Writes package.json in the test folder, then installs the packages that it lists (or runs
 *  opts['setup-command'] instead), the packages of opts.install and the packed .tgz files. */
function installTestProject(testFolder: string, pkg: PackageJson, opts: Options, tgzPaths: string[]) {
  var cwd = testFolder, setupCommand = opts["setup-command"];
  if (opts.verbose)
    console.log("============ writing package.json");
  fs.writeFileSync(path.join(cwd, "package.json"), JSON.stringify(pkg, undefined, 2), 'utf8');

  if (opts.verbose)
    console.log(`============ installing packages with \`${setupCommand || "npm install"}\``);
  if (setupCommand !== undefined) {
    if (setupCommand !== "")
      execSync(setupCommand, {cwd, stdio: 'inherit'});
  } else {
    // A dirty test folder may keep a package-lock.json from the last run, which `npm ci` uses
    if (!fs.existsSync(path.join(cwd, "package-lock.json")) || run("npm", ["ci"], {cwd}).status != 0)
      runAndThrowOnFail("npm", ["install"], {cwd});
  }
  for (let pkgName of opts.install || [])
    runAndThrowOnFail("npm", ["install", "--save-dev", pkgName], {cwd});
  if (opts.verbose)
    console.log(`============ npm install ${tgzPaths.join(' ')}`);
  runAndThrowOnFail("npm", ["install", "--no-save"].concat(tgzPaths), {cwd});
}

/** Runs the tests once per variant (or once, without variants) in opts['test-folder'] and gets
 *  the result of the first variant that failed, else the last result. */
function runVariants(opts: Options, pkgName: string, packages: Workspace[], tgzNames: string[]) {
  // Without variants, run the tests once with the base options (variant name "")
  var variants = opts.variants || { "": {} }, summary: string[] = [];
  var result: SpawnSyncReturns<Buffer> | undefined, copied: string[] = [];
  for (var name of Object.keys(variants)) {
    for (var file of copied) // remove the previous variant's test files
      removeTree(path.join(opts["test-folder"]!, file));
    var start = Date.now();
    var vopts: Options = Object.assign({}, opts, variants[name]);
    vopts.nontest = (vopts.nontest || []).concat(tgzNames);
    var outcome = runTests(vopts, pkgName, packages, name);
    copied = outcome.testFiles;
    if (!result || result.status === 0)
      result = outcome.result; // the first failure, else the last result
    var seconds = ((Date.now() - start) / 1000).toFixed(1);
    summary.push(`${name}: ${outcome.result.status === 0 ? 'passed' : 'FAILED'} in ${seconds}s`);
  }
  if (opts.variants)
    console.log(`========== testpack: variant results:\n  ${summary.join('\n  ')}`);
  return result!;
}

/** Copies the test files to opts['test-folder'], transforms their imports and runs the test
 *  script there. `variant` is the name of the variant, or "" if there are no variants. */
function runTests(opts: Options, pkgName: string, packages: Workspace[], variant: string) {
  var testFolder = opts["test-folder"]!, testFiles = getTestFiles(opts);
  if (opts.verbose)
    console.log("============ copying " + JSON.stringify(testFiles));
  copyFileTree(testFiles, '.', testFolder);
  var transformer = new ImportTransformer(opts, pkgName, packages, testFiles);
  var editCount = transformer.transformAllImports(testFiles, testFolder);
  console.log(`========== testpack: ${testFiles.length} test files copied to ${testFolder}, ` +
    `${editCount} changed`);

  var script = opts["test-script"] || "test";
  console.log(`========== testpack: running ${script} script` + (variant ? ` for variant ${variant}` : ''));
  var env = variant ? Object.assign({}, process.env, { TESTPACK_VARIANT: variant }) : undefined;
  var result = run("npm", ["run", script], { cwd: testFolder, env });
  return { result, testFiles };
}

/** Deletes the test folder if opts.rmdir is set, and the .tgz files */
function cleanUp(testFolder: string, tgzNames: string[], opts: Options) {
  if (opts.rmdir) {
    console.log(`========== testpack: deleting ${testFolder}`);
    try {
      removeTree(testFolder);
    } catch (e: any) {
      console.log(`========== ERROR: ${e.message}`);
    }
  }
  deleteTarballs(tgzNames, opts);
}

/** Deletes the .tgz files made by `npm pack`, unless they were prepacked */
function deleteTarballs(tgzNames: string[], opts: Options) {
  for (var tgzName of opts.prepacked ? [] : tgzNames) {
    if (opts.verbose)
      console.log(`============ testpack: deleting ${tgzName}`);
    try {
      fs.unlinkSync(tgzName);
    } catch (e: any) {
      console.log(`========== ERROR deleting ${tgzName}: ${e.message}`);
    }
  }
}

export function getTestFiles(opts: Options, fromFolder?: string): string[] {
  // Combine all inclusion patterns into one string, as glob requires
  // Note: glob won't match `{foo*}` against `food` - a comma is required
  // inside braces. So we must omit the braces if test-files has length 1.
  var patterns = opts["test-files"];
  var includes = patterns.length === 1 ? patterns[0] : "{" + patterns.join(',') + "}";
  // glob treats backslash as an escape character, so use forward slashes
  var ignore = [path.join(opts["test-folder"]!, '**').replace(/\\/g, '/'), '**/node_modules/**']
    .concat(opts.nontest || []);
  // posix: return forward slashes on Windows too, as glob 7 did
  return glob.sync(includes, {cwd: fromFolder, ignore, nodir: true, posix: true});
}
export function copyFileTree(files: string[], fromFolder: string, toFolder: string)
{
  for (var file of files) {
    var toFile = path.join(toFolder, file);
    fs.mkdirSync(path.dirname(toFile), {recursive: true});
    fs.copyFileSync(path.join(fromFolder, file), toFile);
  }
}

/** Deletes a file or folder, if it exists. On Windows, deleting a folder can fail briefly (e.g.
 *  ENOTEMPTY or EBUSY while another process lets go of a file), so it retries. */
function removeTree(fileOrFolder: string) {
  fs.rmSync(fileOrFolder, {recursive: true, force: true, maxRetries: 10});
}

/** Checks whether `folder` is `descendant` or one of its ancestors (on Windows, too, where
 *  paths have backslashes and drive letters) */
export function isFolderOrAncestor(folder: string, descendant: string) {
  var relative = path.relative(path.resolve(folder), path.resolve(descendant));
  return !relative.startsWith('..') && !path.isAbsolute(relative);
}
