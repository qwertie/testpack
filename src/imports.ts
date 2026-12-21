import * as fs from 'fs';
import * as path from 'path';
import { minimatch as globmatch } from 'minimatch';
import type { Options } from './options';
import type { Workspace } from './packing';

export type ImportMatcher = { exts:string[], regex:string|RegExp, regexOptions?:string };

/** Helper class for transforming import/require commands */
export class ImportTransformer
{
  replacementPairs: [RegExp,string][];
  pairsByPackage: {[name: string]: [RegExp,string][]} = {};
  /** @param packageName  $P in imports of files outside `packages`
   *  @param packages  packed packages: `$P` is the name of the one containing the importing file,
   *         and opts['map-source'] maps imports of their source folders to their published files
   *  @param copiedFiles  test files copied to the test folder (relative imports of them are left
   *         unchanged) */
  constructor(public opts: Options, public packageName: string,
              public packages: Workspace[] = [], public copiedFiles: string[] = []) {
    this.replacementPairs = ImportTransformer.getReplacementPairs(packageName, opts["replace-import"]);
  }

  /** Reads a set of test files and scans it for import/require commands, 
   *  performing replacements on those.
   *  @param opts  opts.regex (combined with defaultRegexes) specifies how
   *         to find import strings, and opts['replace-import'] controls
   *         replacement patterns. Files that appear to be test files
   *         (opts['test-files']) are normally left unchanged.
   *  @param folder  the folder that holds the test files (paths in `testFiles` are relative to it)
   */
  transformAllImports(testFiles: string[], folder = '.') {
    var editCount = 0;
    for (var filename of testFiles) {
      var file = path.join(folder, filename);
      if (this.transformImports(file, file, filename))
        editCount++;
    }
    return editCount;
  }

  /** @param fileName  path of the file relative to the root folder (see transformImportsCore) */
  transformImports(inputFile: string, outputFile: string, fileName = inputFile)
  {
    var matchers = this.getMatchersFor(fileName);
    if (matchers.length > 0) {
      if (this.opts.verbose)
        console.log(`============ trying ${this.replacementPairs.length} replace-import pair(s) in ${fileName}`);
      var file = fs.readFileSync(inputFile, 'utf8');
      var lines = file.split('\n');
      if (this.transformImportsCore(lines, matchers, fileName)) {
        fs.writeFileSync(outputFile, lines.join('\n'), 'utf8');
        return true;
      }
    }
    return false;
  }

  /** Scans a test file's lines for import/require commands via regex,
   *  performing replacements on those. Regexes are imperfect but save
   *  us the trouble of importing some huge JS/TS parser (and also allow
   *  users to support languages other than JS/TS.)
   *  @param matchers  Regular expressions used to locate import/require.
   *         First capture group must be the filename. The "g" option is optional.
   *  @param opts  opts.regex (combined with defaultRegexes) specifies how
   *         to find import strings, and opts['replace-import'] controls
   *         replacement patterns. Files that appear to be test files
   *         (opts['test-files'] except opts.nontest) are left unchanged 
   *         unless opts["replace-test-imports"] is true.
   *         Imports of copied test files (resolved against `fileName`)
   *         are left unchanged too. opts['map-source'] takes precedence
   *         over opts['replace-import'] for the imports it maps.
   *  @param fileName  path of the file relative to the root folder
   */
  transformImportsCore(lines: string[], matchers: RegExp[], fileName = '')
  {
    var changed = false, pairs = this.getReplacementPairsFor(fileName);
    var globalMatchers = matchers.map(m => m.global ? m : new RegExp(m.source, m.flags + 'g'));
    for (var l = 0; l < lines.length; l++) {
      for (var matcher of globalMatchers) {
        // Without a capture group, the second argument is the offset of the match
        lines[l] = lines[l].replace(matcher, (match: string, importFn: string | number) => {
          if (typeof importFn === 'string' && this.isTransformable(importFn, fileName)) {
            // Apply map-source, else replacement patterns
            var newFn = this.mapSourceImport(importFn, fileName) ?? replaceWithFirstPair(importFn, pairs);
            if (this.opts.verbose)
              console.log(`============ replacement on line ${l}: ${importFn} ==> ${newFn}`);
            if (newFn !== importFn) {
              changed = true;
              var i = match.lastIndexOf(importFn);
              return match.slice(0, i) + newFn + match.slice(i + importFn.length);
            }
          }
          return match;
        });
      }
    }
    return changed;
  }

  /** Checks whether to transform `importFn`, imported by `fileName`. Imports of test files (that
   *  match opts['test-files'] or were copied) are left unchanged unless they match opts.nontest or
   *  opts['replace-test-imports'] is true. */
  isTransformable(importFn: string, fileName: string) {
    var opts = this.opts;
    // Ugh: ./test.js does NOT match *test.*, so strip off ./ prefix
    // TODO: In general I guess we should "adapt" the path to the root folder ... or something
    var importFn2 = importFn.match(/^.[/\\]/) ? importFn.slice(2) : importFn;
    return opts["replace-test-imports"] ||
      !(opts["test-files"].some(tp => globmatch(importFn2 + ".js", tp) || globmatch(importFn2, tp)) ||
        this.isCopiedFile(importFn, fileName)) ||
      (opts.nontest || []).some(ig => globmatch(importFn, ig));
  }

  /** If `importFn`, imported by `fileName`, is relative and lands inside a source folder of
   *  opts['map-source'] in a packed package, gets the relative path from `fileName` (in the test
   *  folder) to the corresponding published file in node_modules; otherwise returns undefined. */
  mapSourceImport(importFn: string, fileName: string): string | undefined {
    var map = this.opts["map-source"], target = resolveImport(importFn, fileName);
    var ws = map && target !== undefined ? this.findPackageOf(target) : undefined;
    for (var src of ws ? Object.keys(map!) : []) {
      var rest = path.posix.relative(path.posix.join(ws!.dir, src), target!);
      if (!isOutside(rest)) {
        var published = path.posix.join('node_modules', ws!.pkg.name!, map![src], rest)
          .replace(/\.([mc]?)tsx?$/, '.$1js');
        var result = path.posix.relative(path.posix.dirname(fileName), published);
        return result.startsWith('../') ? result : './' + result;
      }
    }
    return undefined;
  }

  /** Finds the innermost packed package whose folder contains `file` */
  findPackageOf(file: string): Workspace | undefined {
    var found: Workspace | undefined;
    for (var ws of this.packages) {
      if (!isOutside(path.posix.relative(ws.dir, file)) && (!found || ws.dir.length > found.dir.length))
        found = ws;
    }
    return found;
  }

  /** Checks whether the relative import `importFn` in `fileName` refers to a copied test file:
   *  the file itself, or a script whose name differs only in its script extension (so that
   *  `./helper.js` and `./helper` refer to helper.ts), or the index script of a folder. */
  isCopiedFile(importFn: string, fileName: string) {
    var target = resolveImport(importFn, fileName);
    var modules = target === undefined ? [] : [removeScriptExt(target), target + '/index'];
    return this.copiedFiles.some(f => f === target || removeScriptExt(f) !== f && modules.includes(removeScriptExt(f)));
  }

  getReplacementPairsFor(fileName: string) {
    var ws = this.findPackageOf(fileName);
    return !ws ? this.replacementPairs : (this.pairsByPackage[ws.pkg.name!] ||=
      ImportTransformer.getReplacementPairs(ws.pkg.name!, this.opts["replace-import"]));
  }

  static getReplacementPairs(pkgName: string, patterns?: string[]): [RegExp,string][] {
    if (patterns)
      return patterns.map(v => {
        var delim = v[v.length - 1];
        var first = v.indexOf(delim);
        var middle = v.indexOf(delim, first + 1);
        var regex = matchWhole(v.slice(first + 1, middle));
        var repl = v.slice(middle + 1, v.length - 1);
        return [new RegExp(regex.replace("$P", pkgName)),
                            repl.replace("$P", pkgName)] as [RegExp, string];
      });
    else
      return [[/^\.\.?([\/\\].*)$/, pkgName + "$1"], [/^\.\.?$/, pkgName]];

    function matchWhole(s: string) {
      return s[0] === '^' || s.endsWith('$') ? s : ('^' + s + '$');
    }
  }

  static jsExts = ["js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts"];
  // Each import must match only one regex, or it could be transformed twice
  static defaultRegexes: ImportMatcher[] = [
    { exts: ImportTransformer.jsExts, regex: /require\s*\(\s*"((?:[^\\"]|\\.)*)"/ },
    { exts: ImportTransformer.jsExts, regex: /require\s*\(\s*'((?:[^\\']|\\.)*)'/ },
    { exts: ImportTransformer.jsExts, regex: /[a-zA-Z0-9_}*]\s*from\s*"((?:[^\\"]|\\.)*)"/ },
    { exts: ImportTransformer.jsExts, regex: /[a-zA-Z0-9_}*]\s*from\s*'((?:[^\\']|\\.)*)'/ },
    // import("...") and import "..."
    { exts: ImportTransformer.jsExts, regex: /\bimport\s*\(?\s*"((?:[^\\"]|\\.)*)"/ },
    { exts: ImportTransformer.jsExts, regex: /\bimport\s*\(?\s*'((?:[^\\']|\\.)*)'/ },
  ];
  
  /** Gets regexes for finding import/require expressions in a particular file
   *  based on opts.regex. */
  getMatchersFor(fileName: string): RegExp[]
  {
    var ext = fileName.indexOf('.') > 0 ? path.extname(fileName).slice(1) : fileName;
    var results: RegExp[] = [];
    for (var matcher of ImportTransformer.defaultRegexes.concat(this.opts.regex || [])) {
      if (matcher.exts.indexOf(ext) > -1) {
        if (matcher.regex instanceof RegExp)
          results.push(matcher.regex);
        else
          results.push(new RegExp(matcher.regex, matcher.regexOptions));
      }
    }
    return results;
  }
}

/////////////////////////////////////////////////////////////////////////////
// Lower-level functions

/** Resolves a relative import (`.`, `..`, or starting with `./` or `../`) against the folder of
 *  `fileName`, giving a normalized path relative to the root folder; other imports give undefined */
export function resolveImport(importFn: string, fileName: string): string | undefined {
  return /^\.\.?(\/|$)/.test(importFn) ? path.posix.join(path.posix.dirname(fileName), importFn) : undefined;
}

/** Checks whether a relative path (from path.relative) leaves its starting folder */
function isOutside(relativePath: string) {
  return /^\.\.(\/|$)/.test(relativePath) || path.posix.isAbsolute(relativePath);
}

/** Applies the first replace-import pair that changes `importFn` */
function replaceWithFirstPair(importFn: string, pairs: [RegExp,string][]) {
  for (var [from, to] of pairs) {
    var result = importFn.replace(from, to);
    if (result !== importFn)
      return result;
  }
  return importFn;
}

function removeScriptExt(file: string) {
  return file.replace(/\.[mc]?[jt]sx?$/, '');
}
