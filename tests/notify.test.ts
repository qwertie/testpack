import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { isatty } from 'tty';
import * as tp from "..";

// Keeps these tests from showing notifications, and from running npm
jest.mock('child_process', () => ({ ...jest.requireActual('child_process'), spawnSync: jest.fn() }));
jest.mock('tty', () => ({ ...jest.requireActual('tty'), isatty: jest.fn() }));
var spawn = spawnSync as unknown as jest.Mock;
var isTerminal = isatty as unknown as jest.Mock;
var log: jest.SpyInstance;

beforeEach(() => {
  spawn.mockReset().mockReturnValue({ status: 0 });
  isTerminal.mockReturnValue(true);
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => log.mockRestore());

/** Runs testPack with a prepacked file, and an `npm run` that exits with the given code.
 *  Gets testPack's exit code, the text of each notification and the number of pauses.
 *  @param pauseResult What spawnSync returns for the process that waits for Enter */
function runTestPack(testStatus: number, options: object, pauseResult: object = { status: 0 }) {
  var temp = fs.mkdtempSync(path.join(os.tmpdir(), 'testpack-notify-'));
  try {
    var tgz = path.join(temp, 'foo.tgz');
    fs.writeFileSync(tgz, '');
    spawn.mockImplementation((command, args) => command === process.execPath
      ? pauseResult
      : { status: args[0] === 'run' ? testStatus : 0 });
    // The dress rehearsal's package.json has a setup-command, which would really run
    var status = tp.testPack(tp.refineOptions({ 'setup-command': '',
      'test-folder': path.join(temp, 'test'), 'test-files': 'package.json', prepacked: tgz, ...options })).status;
    return { status, notifications: getNotifications(), pauses: countPauses() };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

/** Gets the arguments and environment, as text, of each command that shows a notification */
function getNotifications(): string[] {
  return spawn.mock.calls.filter(([command]) => command !== 'npm' && command !== process.execPath)
    .map(([, args, { env }]) => [...args, env.TESTPACK_NOTIFY_TITLE, env.TESTPACK_NOTIFY_MESSAGE].join('\n'));
}

/** Counts the child processes that wait for the Enter key */
function countPauses() {
  return spawn.mock.calls.filter(([command]) => command === process.execPath).length;
}

test('notify option: says whether the tests passed', () => {
  var passed = runTestPack(0, { notify: true });
  expect(passed).toEqual({ status: 0, notifications: [expect.stringMatching(/testpack passed/)], pauses: 0 });
  spawn.mockClear();
  var failed = runTestPack(3, { notify: true });
  expect(failed).toEqual({ status: 3, notifications: [expect.stringMatching(/testpack FAILED/)], pauses: 0 });
});

test('notify option: also notifies when testpack throws', () => {
  expect(() => tp.testPack(tp.refineOptions({ 'test-folder': '.', notify: true }))).toThrow(/test folder/);
  expect(getNotifications()).toEqual([expect.stringMatching(/testpack FAILED/)]);
});

test('notify option: also notifies when package.json is invalid', () => {
  expect(() => tp.testPack({ 'test-files': [], 'packagejson-file': 'readme.md', notify: true })).toThrow(/readme.md/);
  expect(getNotifications()).toEqual([expect.stringMatching(/The package is not ready/)]);
});

test('no notification without the notify option', () => {
  expect(runTestPack(0, {})).toEqual({ status: 0, notifications: [], pauses: 0 });
});

test('pause option: waits for Enter after notifying that the tests passed', () => {
  expect(runTestPack(0, { pause: true, notify: true })).toEqual({
    status: 0, notifications: [expect.stringMatching(/Press Enter/)], pauses: 1 });
  expect(spawn.mock.calls[spawn.mock.calls.length - 1][0]).toBe(process.execPath);
});

test('pause option: does not wait if the tests fail, or without a terminal', () => {
  expect(runTestPack(3, { pause: true })).toMatchObject({ status: 3, pauses: 0 });
  isTerminal.mockReturnValue(false);
  expect(runTestPack(0, { pause: true })).toMatchObject({ status: 0, pauses: 0 });
});

test('pause option: testpack fails if the pause is interrupted or cannot start', () => {
  expect(() => runTestPack(0, { pause: true }, { status: null, signal: 'SIGINT' })).toThrow(/SIGINT/); // Ctrl+C
  expect(() => runTestPack(0, { pause: true }, { status: null, error: new Error('EMFILE') })).toThrow(/EMFILE/);
});

test('pause option: the end of the input (Ctrl+D) does not count as Enter', () => {
  runTestPack(0, { pause: true });
  var [command, args] = spawn.mock.calls[spawn.mock.calls.length - 1];
  expect(jest.requireActual('child_process').spawnSync(command, args, { input: '' }).status).toBe(1);
});

test('notify and pause options must be boolean', () => {
  expect(() => tp.refineOptions({ pause: 'yes' })).toThrow(/pause should be a boolean/);
  expect(() => tp.refineOptions({ notify: 'yes' })).toThrow(/notify should be a boolean/);
});

test('notify logs a failure instead of throwing', () => {
  spawn.mockReturnValue({ status: null, error: new Error('spawnSync notify-send ENOENT') });
  tp.notify('title', 'message');
  expect(log).toHaveBeenCalledWith(expect.stringMatching(/could not show a notification: .*ENOENT/));
});

test('getNotifyCommand passes the text unchanged on each platform', () => {
  var title = `"It's" <b>`, message = '$(whoami) & `x`';
  expect(tp.getNotifyCommand('win32', title, message)).toMatchObject({
    command: 'powershell.exe', env: { TESTPACK_NOTIFY_TITLE: title, TESTPACK_NOTIFY_MESSAGE: message } });
  var mac = tp.getNotifyCommand('darwin', title, message);
  expect(mac.command).toBe('osascript');
  expect(mac.args.slice(-2)).toEqual([title, message]);
  expect(tp.getNotifyCommand('linux', title, message)).toEqual({
    command: 'notify-send', args: ['--', title, message] });
});
