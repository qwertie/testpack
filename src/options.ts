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
  "notify"?: boolean; // Show a desktop notification when testpack finishes?
  "pause"?: boolean; // Wait for the Enter key after the tests pass?
  "verbose"?: boolean;
  "delete-on-fail"?: boolean; // Delete tgz and test folder when npm test fails?
  "prepacked"?: string|boolean;
  "workspaces"?: boolean|string[]; // true = all non-private workspaces
  "map-source"?: {[sourceFolder: string]: string}; // e.g. {"src": "dist/esm"}
  "variants"?: {[name: string]: Partial<Options>};
}
/** For each option, the function that refineOptions uses to check its value and convert it to its
 *  type in Options, and whether a variant can change the option. Options are checked in this order. */
const optionTable: {[option: string]: [refine: (value: any, option: string) => any, canVary?: boolean]} = {
  "test-files": [toList, true],
  "nontest": [toList, true],
  "packagejson": [checkEditSpecs],
  "packagejson-file": [checkType('string')],
  "replace-import": [refineReplaceImport, true],
  "replace-test-imports": [checkType('boolean'), true],
  "regex": [refineRegexes, true],
  "install": [toCommaList],
  "keep": [toCommaList],
  "test-folder": [checkType('string')],
  "rmdir": [checkType('boolean')],
  "dirty": [checkType('boolean')],
  "setup-command": [checkType('string')],
  "test-script": [checkType('string'), true],
  "delete-on-fail": [checkType('boolean')],
  "notify": [checkType('boolean')],
  "pause": [checkType('boolean')],
  "prepacked": [checkType('boolean', 'string')],
  "workspaces": [(v, k) => typeof v === 'boolean' ? v : toCommaList(v, k)],
  "map-source": [refineMapSource, true],
  "variants": [refineVariants],
  "verbose": [v => v, true], // not checked
};
/** Options that a variant can change */
export const variantKeys = Object.keys(optionTable).filter(k => optionTable[k][1]);

export const defaultTestPatterns = ["*test*/**", "test*", "*test.*", "*tests.*", "tsconfig.json",
  "vitest.config.*", "vitest.*.config.*", "jest.config.*"];

/** Converts args (produced by minimist or read from package.json)
 *  to the Options interface and performs type checking. */
export function refineOptions(args: any): Options {
  var k = 'test-files';
  if (args[k] == null || args[k].length === 0) {
    args[k] = args._;
    delete args._;
  }
  for (var option of Object.keys(optionTable)) {
    if (args[option] !== undefined)
      args[option] = optionTable[option][0](args[option], option);
  }
  if (!args[k] || args[k].length === 0)
    args[k] = defaultTestPatterns;
  return args as Options;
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

/** Validates the packagejson option. Originally this code converted the
 *  strings to objects; unfortunately we need to be able to store the 
 *  output of refineOptions() in JSON format so it can go in package.json,
 *  and you can use undefined as a delete command:
 *    --packagejson=+foo:{bar:undefined}
 *  undefined is not allowed in JSON so we must leave it in string format,
 *  although this means it will have to be eval'd twice: once here for
 *  validation and again when the edits are actually applied. */
function checkEditSpecs(specs: any) {
  try {
    for (var spec of asArray(specs))
      editSpecToObject(spec);
  } catch (e: any) {
    throw new Error(`Error in 'packagejson' option: ${e.message}`);
  }
  return specs;
}

function refineReplaceImport(v: any, k: string) {
  var patterns = toList(v, k);
  expect(patterns.every(p => p[0] === p[p.length-1] && p.indexOf(p[0], 1) < p.length-1), 
    "Syntax error in replace-import: expected three slashes/delimiters");
  // Check regex syntax (SyntaxError thrown if invalid)
  ImportTransformer.getReplacementPairs('$P', patterns);
  return patterns;
}

function refineRegexes(v: any, k: string): ImportMatcher[] {
  expect(typeof v === 'string' || Array.isArray(v), `${k} should be an array`);
  return asArray(v).map((regex: any) => {
    if (typeof regex === 'string')
      regex = parseRegex(regex);
    expect(regex.exts !== undefined && regex.regex !== undefined, 
      'regex option should contain "exts" and "regex" subkeys');
    checkArrayOf(regex.exts, 'string', 'exts');
    checkType('string')(regex.regex, 'regex');
    if (regex.regexOptions !== undefined)
      checkType('string')(regex.regexOptions, 'regexOptions');
    return regex;
  });
}

/** Parses a regex in the form `ext1,ext2/regex/options`, where any punctuation can replace `/` */
function parseRegex(s: string) {
  var i = s.match(/^[a-zA-Z,]*/)![0].length, end = s.lastIndexOf(s.charAt(i));
  expect(i < s.length - 1 && end > i, "syntax error in 'regex' option");
  var matcher: ImportMatcher = { exts: s.slice(0, i).split(','), regex: s.slice(i + 1, end) };
  if (end + 1 < s.length)
    matcher.regexOptions = s.slice(end + 1);
  return matcher;
}

function refineMapSource(v: any, k: string) {
  if (typeof v === 'string' || Array.isArray(v))
    v = Object.fromEntries(toCommaList(v, k).map(pair => splitInTwo(pair, ':')));
  expect(isObject(v) && Object.values(v).every(to => typeof to === 'string'),
    `${k} should be an object such as {"src": "dist/esm"}, or a string such as src:dist/esm`);
  // Imports use slashes, also on Windows
  return Object.fromEntries(Object.entries<string>(v).map(fromTo => fromTo.map(f => f.replace(/\\/g, '/'))));
}

function refineVariants(v: any, k: string) {
  if (typeof v === 'string')
    v = evalToObject(v);
  expect(isObject(v) && Object.keys(v).length > 0, `${k} should be an object that maps names to options`);
  for (var name of Object.keys(v))
    v[name] = refineVariant(name, v[name]);
  return v;
}

function refineVariant(name: string, variant: any) {
  expect(isObject(variant), `variant ${name} should be an object`);
  var keys = Object.keys(variant), unsupported = keys.filter(k => variantKeys.indexOf(k) < 0);
  expect(unsupported.length === 0, `variant ${name} has option(s) that a variant can't change: ${unsupported}`);
  try {
    var refined = refineOptions(Object.assign({}, variant));
    return Object.fromEntries(Object.entries(refined).filter(([k]) => keys.indexOf(k) > -1));
  } catch (e: any) {
    throw new Error(`Error in variant ${name}: ${e.message}`);
  }
}

/** Gets a function that checks that an option has one of the given types */
function checkType(...types: string[]) {
  return (v: any, k: string) => {
    expect(types.indexOf(typeof v) > -1, `${k} should be a ${types.join(' or ')}`);
    return v;
  };
}

function toList(v: any, k: string): string[] {
  return checkArrayOf(asArray(v), 'string', k);
}

function toCommaList(v: any, k: string): string[] {
  return flatten(toList(v, k).map(s => s.split(',')));
}

function checkArrayOf(v: any, type: string, k: string) {
  expect(Array.isArray(v) && v.every((x: any) => typeof x === type), `${k} should be an array of ${type}`);
  return v;
}

function isObject(v: any) {
  return v instanceof Object && !Array.isArray(v);
}

function splitInTwo(s:string, delim:string) {
  let i = s.indexOf(delim);
  return i < 0 ? [s, undefined] : [s.slice(0, i), s.slice(i + delim.length)];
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
