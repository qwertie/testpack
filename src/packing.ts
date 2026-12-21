import * as fs from 'fs';
import * as path from 'path';
import * as glob from 'glob';
import * as _ from 'underscore';
import { minimatch as globmatch } from 'minimatch';
import { run, flatten, expect, asArray } from './misc';
import { Options, editSpecToObject, merge } from './options';

export type PackageJson = {
  "name"?: string;
  "version"?: string;
  "dependencies"?: any;
  "devDependencies"?: any;
  "optionalDependencies"?: any;
  "scripts"?: any;
  "testpack"?: any;
  "files"?: any;
  "private"?: boolean;
  "workspaces"?: string[];
  "overrides"?: any;
};
/** A package folder that testpack packs: a workspace, or the root package (dir '.'). `dir` is
 *  relative to the root folder and uses slashes; `tgz` is the file produced by `npm pack`. */
export type Workspace = { dir: string, pkg: PackageJson, tgz?: string };

export function readPackageJson(filename?: string): PackageJson {
  filename = filename || "package.json";
  // If package.json not found, try parent folders
  while (!fs.existsSync(filename)) {
    try {
      // Use chdir because all other files are relative to package.json
      process.chdir('..');
    } catch {
      break;
    }
  }
  return readJson(filename);
}

function readJson(filename: string): PackageJson {
  try {
    var packageText = fs.readFileSync(filename, 'utf8');
    return JSON.parse(packageText) as PackageJson;
  } catch (e: any) {
    throw new Error(`Error reading ${filename}: ${e.message}`);
  }
}

/** @param overrides In workspace mode, entries to add to `overrides` (see getOverrides) */
export function transformPackageJson(pkg: PackageJson, opts: Options, overrides?: {[name: string]: string}): PackageJson
{
  pkg = Object.assign({}, pkg); // clone it

  // package.json's name is not allowed to be the same as one of its dependencies.
  pkg.name += "-test"; // So make it unique.

  pkg.testpack = opts; // Remember options used to make the new package.json

  // Remove the most unimportant settings to reduce clutter
  delete (pkg as any).description;
  delete (pkg as any).keywords;
  delete (pkg as any).bugs;
  delete (pkg as any).bin;   // not applicable in test folder
  delete (pkg as any).main;  // not applicable in test folder
  delete (pkg as any).files; // not applicable in test folder
  delete (pkg as any).peerDependencies;    // not applicable in test folder
  delete (pkg as any).bundledDependencies; // not applicable in test folder

  // Delete all dependencies except popular unit test frameworks
  // and packages that the user whitelisted.
  var whitelist = ["mocha", "jasmine", "jest", "qunit", "enzyme", "tape", "ava", "vitest", "@vitest/*"];
  if (opts.keep)
    whitelist = whitelist.concat(opts.keep);
  pkg.dependencies = filterToWhitelist(pkg.dependencies, whitelist);
  pkg.devDependencies = filterToWhitelist(pkg.devDependencies, whitelist);
  pkg.optionalDependencies = filterToWhitelist(pkg.optionalDependencies, whitelist);
  function filterToWhitelist(deps: any, whitelist: string[]) {
    if (deps)
      deps = _.pick(deps, (v:any,key:any) => {
        return whitelist.some(v => globmatch(key, v));
      });
    return deps;
  }

  if (pkg.scripts) {
    delete pkg.scripts.prepare;
    delete pkg.scripts.postinstall;
  }
  if (overrides) {
    delete pkg.workspaces; // the test folder has no workspaces
    pkg.overrides = Object.assign({}, pkg.overrides, overrides);
  }

  for (var spec of asArray(opts['packagejson'] || [])) {
    let edits = editSpecToObject(spec);
    pkg = merge(pkg, edits);
  }
  return pkg;
}

// Converts pkg.name of @scoped/package to scoped-package. This function is 
// used to predict the .tgz produced by npm AND to choose the test folder.
export function getNameWithoutSlash(pkg: PackageJson) {
  return (pkg.name || 'undefined').replace(/@([^\/]*)\/(.*)/, "$1-$2");
}

/** Runs `npm pack` (unless opts.prepacked is set) and returns the name of the .tgz file.
 *  @param dir The package's folder, e.g. a workspace's; npm packs it into the current folder.
 *         (`npm pack -w name` would also pack workspaces nested in its folder.) */
export function runNpmPack(pkg: PackageJson, opts: Options, dir = '.'): string {
  var pkgName = `${getNameWithoutSlash(pkg)}-${pkg['version']}.tgz`;
  if (typeof opts.prepacked === 'string')
    pkgName = opts.prepacked;
  if (!opts.prepacked) {
    var args = dir === '.' ? ["pack"] : ["pack", "--pack-destination", path.relative(dir, '.')];
    var error = run("npm", args, {cwd: dir}).status;
    if (error) throw new Error(`npm pack failed (code ${error})`);
  }
  if (!fs.existsSync(pkgName))
    throw new Error(`Expected ${pkgName} to exist but it doesn't.`);
  return pkgName;
}

/** Finds the workspaces listed by the root package.json (in the current folder) that the
 *  `workspaces` option chooses: all non-private ones (`true`), or those with the given names. */
export function findWorkspaces(root: PackageJson, chosen: true | string[]): Workspace[] {
  expect(Array.isArray(root.workspaces), `The workspaces option requires a "workspaces" array in package.json`);
  var dirs = flatten(root.workspaces!.map(pattern => glob.sync(pattern + '/package.json', { posix: true })))
    .map(file => path.posix.dirname(file));
  var all: Workspace[] = _.uniq(dirs).map(dir => ({ dir, pkg: readJson(path.join(dir, 'package.json')) }));
  var found = all.filter(ws => chosen === true ? !ws.pkg.private : chosen.indexOf(ws.pkg.name!) > -1);
  var missing = chosen === true ? [] : _.difference(chosen, found.map(ws => ws.pkg.name!));
  expect(missing.length === 0, `Workspace(s) not found: ${missing}`);
  return found;
}

/** Gets the `overrides` that make every dependency on a packed package use its .tgz file.
 *  @param rootDir path of the root folder relative to the test folder */
export function getOverrides(packages: Workspace[], rootDir: string) {
  var overrides: {[name: string]: string} = {};
  for (var p of packages)
    overrides[p.pkg.name!] = 'file:' + path.join(rootDir, p.tgz!).replace(/\\/g, '/');
  return overrides;
}
