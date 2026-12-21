import * as _ from 'underscore';
import { isPrimitive, flatten, expect, asArray } from './misc';
import { ImportTransformer } from './imports';
import type { ImportMatcher } from './imports';
import type { PackageJson } from './packing';

// See index.ts / readme.md for documentation
export interface Options {
  "test-files": string[];      // glob patterns
  "nontest"?: string[];        // files not to be treated as tests
  "packagejson"?: any;         // --package.json=...
  "packagejson-file"?: string; // file to load (generated file is always package.json)
  "replace-import"?: string[]; // each string has the form /pat1/pat2/ (delimiter can vary)
  "replace-test-imports"?: boolean; // normally false
  "regex"?: ImportMatcher[];
  "install"?: string[];
  "keep"?: string[];
  "test-folder"?: string;
  "rmdir"?: boolean;
  "dirty"?: boolean;
  "setup-command"?: string;  // A command to run instead of "npm install".
  "noinstall"?: boolean;
  "test-script"?: string;
  "verbose"?: boolean;
  "delete-on-fail"?: boolean; // Delete tgz and test folder when npm test fails?
  "prepacked"?: string|boolean;
  "workspaces"?: boolean|string[]; // true = all non-private workspaces
  "map-source"?: {[sourceFolder: string]: string}; // e.g. {"src": "dist/esm"}
  "variants"?: {[name: string]: Partial<Options>};
}
/** Options that a variant can change */
export const variantKeys = ["test-files", "nontest", "replace-import", "replace-test-imports", "regex", "map-source",
  "test-script", "verbose"];

export const defaultTestPatterns = ["*test*/**", "test*", "*test.*", "*tests.*", "tsconfig.json",
  "vitest.config.*", "vitest.*.config.*", "jest.config.*"];

/** Converts args (produced by minimist or read from package.json)
 *  to the Options interface and performs type checking. */
export function refineOptions(args: any): Options {
  var k: string, i = 0, c: string;
  if (args[k = 'test-files'] == null || args[k].length === 0) {
    args[k] = args._;
    delete args._;
  }
  maybeUpgradeToArrayOfString(args, k = 'test-files', false);
  if (!args[k] || args[k].length === 0)
    args[k] = defaultTestPatterns;
  maybeUpgradeToArrayOfString(args, 'nontest', false);

  if (args[k = 'packagejson'] !== undefined) {
    // Validate non-object options. Originally this code converted the
    // strings to objects; unfortunately we need to be able to store the 
    // output of refineOptions() in JSON format so it can go in package.json,
    // and you can use undefined as a delete command:
    //   --packagejson=+foo:{bar:undefined}
    // undefined is not allowed in JSON so we must leave it in string format,
    // although this means it will have to be eval'd twice: once here for
    // validation and again when the edits are actually applied.
    try {
      for (var spec of asArray(args[k]))
        editSpecToObject(spec);
    } catch (e: any) {
      throw new Error(`Error in 'packagejson' option: ${e.message}`);
    }
  }
  expectType(args, 'packagejson-file', 'string');

  if (args[k = 'replace-import'] !== undefined) {
    maybeUpgradeToArrayOfString(args, k, false);
    expect((args[k] as string[]).every(v => v[0] === v[v.length-1] && v.indexOf(v[0], 1) < v.length-1), 
      "Syntax error in replace-import: expected three slashes/delimiters");
    // Check regex syntax (SyntaxError thrown if invalid)
    ImportTransformer.getReplacementPairs('$P', args[k]);
  }
  expectType(args, 'replace-test-imports', 'boolean');

  if (args[k = 'regex'] !== undefined) {
    if (typeof args[k] === 'string')
      args[k] = [args[k]];
    else
      expect(Array.isArray(args[k]), `${k} should be an array`);
    var regexes: any[] = args[k];
    for (var r = 0; r < regexes.length; r++) {
      var regex = regexes[r];
      if (typeof regex === 'string') {
        while((c = regex.charAt(i)) >= 'a' && c <= 'z' || 
              c >= 'A' && c <= 'Z' || c == ',')
              i++;
        var exts = regex.slice(0, i).split(',');
        var end_i = regex.lastIndexOf(regex.charAt(i));
        expect(i < regex.length - 1 && end_i > i, "syntax error in 'regex' option");
        regexes[r] = { exts, regex: regex.slice(i+1, end_i) };
        if (end_i + 1 < regex.length)
          regexes[r].regexOptions = regex.slice(end_i + 1);
        regex = regexes[r];
      }
      expect(regex.exts !== undefined && regex.regex !== undefined, 
        'regex option should contain "exts" and "regex" subkeys');
      expectArrayOf(regex, 'exts', 'string');
      expectType(regex, 'regex', 'string');
      expectType(regex, 'regexOptions', 'string');
    }
  }

  maybeUpgradeToArrayOfString(args, 'install', true);
  maybeUpgradeToArrayOfString(args, 'keep', true);
  expectType(args, 'test-folder', 'string');
  expectType(args, 'rmdir', 'boolean');
  expectType(args, 'dirty', 'boolean');
  expectType(args, 'setup-command', 'string');
  expectType(args, 'test-script', 'string');
  expectType(args, 'delete-on-fail', 'boolean');
  if (args[k = 'prepacked'] !== undefined) {
    expect(args[k] !== null && (typeof args[k] === 'boolean' || typeof args[k] === 'string'),
      `${k} should be a boolean or string`);
  }
  if (typeof args[k = 'workspaces'] !== 'boolean')
    maybeUpgradeToArrayOfString(args, k, true);
  if (typeof args[k = 'map-source'] === 'string' || Array.isArray(args[k])) {
    maybeUpgradeToArrayOfString(args, k, true);
    args[k] = _.object(args[k].map((pair: string) => splitInTwo(pair, ':')));
  }
  if (args[k] !== undefined) {
    expect(isObject(args[k]) && _.every(args[k], v => typeof v === 'string'),
      `${k} should be an object such as {"src": "dist/esm"}, or a string such as src:dist/esm`);
    // Imports use slashes, also on Windows
    args[k] = _.object(_.map(args[k], (to: string, from) => [from, to].map(f => f.replace(/\\/g, '/'))));
  }
  if (args[k = 'variants'] !== undefined) {
    if (typeof args[k] === 'string')
      args[k] = evalToObject(args[k]);
    expect(isObject(args[k]) && !_.isEmpty(args[k]), `${k} should be an object that maps names to options`);
    for (var name of Object.keys(args[k]))
      args[k][name] = refineVariant(name, args[k][name]);
  }

  return args as Options;

  function refineVariant(name: string, variant: any) {
    expect(isObject(variant), `variant ${name} should be an object`);
    var keys = Object.keys(variant), unsupported = _.difference(keys, variantKeys);
    expect(unsupported.length === 0, `variant ${name} has option(s) that a variant can't change: ${unsupported}`);
    try {
      return _.pick(refineOptions(Object.assign({}, variant)), keys);
    } catch (e: any) {
      throw new Error(`Error in variant ${name}: ${e.message}`);
    }
  }
  function isObject(v: any) {
    return v instanceof Object && !Array.isArray(v);
  }

  function expectType(args: any, k: string, type: string) {
    if (args[k] !== undefined) {
      expect(args[k] !== null && typeof args[k] === type,
        `${k} should be a ${type}`);
    }
  }
  function expectArrayOf(args: any, k: string, type: string) {
    if (args[k] !== undefined) {
      expect(Array.isArray(args[k]) && args[k].every((v:any) => typeof v === type), 
        `${k} should be an array of ${type}`);
    }
  }
  function maybeUpgradeToArrayOfString(args: any, k: string, commaSeparated: boolean) {
    if (args[k] !== undefined) {
      args[k] = asArray(args[k]);
      expectArrayOf(args, k, 'string');
      if (commaSeparated)
        args[k] = flatten(args[k].map((s: string) => s.split(',')));
      return true;
    }
    return false;
  }
  function splitInTwo(s:string, delim:string) {
    let i = s.indexOf(delim);
    return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + delim.length)];
  }
}

export function combineOptions(pkg: PackageJson, opts: Options): Options {
  if (!pkg.testpack)
    return opts;
  var pkgArgs: Options = refineOptions(Object.assign({}, pkg.testpack));
  var combined = Object.assign({}, pkgArgs, opts);
  if (opts["test-files"] === defaultTestPatterns) // no test patterns on the command line
    combined["test-files"] = pkgArgs["test-files"];
  return combined;
}

export function editSpecToObject(spec: any) {
  if (typeof spec === 'string')
    spec = evalToObject(spec);
  expect(spec instanceof Object, `packagejson must be object or string`);
  return spec;
}

export function evalToObject(data: string) {
  if (data.charAt(0) !== '{')
    data = "{"+data+"}";
  data = "("+data+")";
  // Shouldn't be too dangerous: we expect to be run from a shell
  // or by a script in package.json, and commands in those places
  // can probably run arbitrary code already.
  return eval(data);
}

export function merge(oldVal: any, newVal: any) {
  // If the new value is a primitive, it overwrites the old value.
  // If the old value is a primitive, it is treated as an array.
  // If both are arrays, they are concatenated.
  // If either one is an object, they are merged in the obvious way.
  if (isPrimitive(newVal))
    return newVal;
  if (isPrimitive(oldVal))
    oldVal = [oldVal];
  // Neither is a primitive, so each one is an array or object.
  if (Array.isArray(oldVal) && Array.isArray(newVal))
    return oldVal.concat(newVal);
  return mergeObjects(oldVal, newVal);
}
export function mergeObjects(oldVal:any, newVal:any) {
  var obj = Object.assign({}, oldVal);
  for (let key of Object.keys(newVal)) {
    if (newVal[key] === undefined)
      delete obj[key];
    else if (obj[key] === undefined)
      obj[key] = newVal[key];
    else
      obj[key] = merge(obj[key], newVal[key]);
  }
  return obj;
}
