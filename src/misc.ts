// Stuff that should have already existed in JavaScript, but doesn't
// Sad fact: this WAS called util.ts but import from './util' didn't work
//           in ts-node, although it worked properly when compiled with tsc.
import * as fs from 'fs';
import * as path from 'path';
import {isatty} from 'tty';
import {spawnSync, SpawnSyncOptions, SpawnSyncReturns} from 'child_process';

export function escapeRegExp(str: string) { // From Mozilla
  return str.replace(/([.*+?^=!:${}()|\[\]\/\\])/g, "\\$1");
}

export function replaceAll(str: string, find: string, replacement: string) {
  return str.replace(new RegExp(escapeRegExp(find), 'g'), replacement);
}

export function isPrimitive(x:any) {
  return x == null || typeof x === 'string' || typeof x === 'boolean' || typeof x === 'number';
}

/** Run an external process synchronously and throws if error
 * Note 1: the arguments must be provided separately, e.g. instead
 *   of run("npm install"), use run("npm", ["install"]).
 * Note 2: I don't think this goes through a shell (e.g. bash) and
 *   IIRC on Linux, expansion of wildcards is done by the shell, not
 *   by the target program. So don't use wildcard arguments here.
 */
export function run(command: string, args: string[], options?: SpawnSyncOptions): SpawnSyncReturns<Buffer>
{
  // On Windows, {shell: true} is required for running batch files
  // (shell scripts) and many Node.js tools are actually batch files.
  options = Object.assign({cwd: '.', stdio: 'inherit', shell: true}, options);
  var result = spawnSync(command, args, options) as SpawnSyncReturns<Buffer>;
  return result; // Note: result.stdout==null when {stdio:'inherit'}
}

export function runAndThrowOnFail(command: string, args: string[], options?: SpawnSyncOptions): SpawnSyncReturns<Buffer>
{
  var result = run(command, args, options);
  if (result.error) throw result.error; // e.g. the command could not be started
  if (result.signal) throw new Error(`${command} signal: ${result.signal}`);
  if (result.status) throw new Error(`${command} exited with code ${result.status}`);
  return result;
}

/** Checks whether the input is a terminal, where someone could press Enter. (It avoids
 *  process.stdin because using that can change how child processes read the terminal.) */
export function canPause() {
  return isatty(0);
}

/** Waits for the user to press Enter. Throws if Ctrl+C or the end of the input (Ctrl+D) interrupts it. */
export function pause() {
  console.log("========== testpack: press Enter to continue");
  // Node.js can't reliably read a terminal synchronously, so a child process reads it. It ignores
  // what was typed before the pause (e.g. during the tests), which arrives as soon as it starts.
  var script = `var start = Date.now();
    process.stdin.on('data', d => Date.now() - start > 200 && String(d).includes('\\n') && process.exit(0));
    process.stdin.on('end', () => process.exit(1));`;
  runAndThrowOnFail(process.execPath, ["-e", script], {shell: false});
}

export function expect(test: boolean, err: string) {
  if (!test) throw new Error(err);
}

export function asArray<T>(v: T | T[]): T[] {
  return Array.isArray(v) ? v : [v];
}

// Array.prototype.flat is not yet available
export function flatten(array: any[]): any[] {
  const stack = [...array];
  const result = [];
  while (stack.length) {
    const next = stack.pop();
    if (Array.isArray(next))
      stack.push(...next);
    else
      result.push(next);
  }
  return result.reverse();
}
