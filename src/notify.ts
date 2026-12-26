import { spawnSync } from 'child_process';

/** Shows a desktop notification and rings the terminal bell. If the notification can't be shown,
 *  it logs the reason instead of throwing, as that says nothing about the package being tested. */
export function notify(title: string, message: string) {
  if (process.stdout.isTTY)
    process.stdout.write('\x07');
  var { command, args, env } = getNotifyCommand(process.platform, title, message);
  var result = spawnSync(command, args, {
    env: Object.assign({}, process.env, env), encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (result.error || result.status !== 0) {
    var reason = result.error ? result.error.message : result.stderr || `${command} exited with code ${result.status}`;
    console.log(`========== testpack: could not show a notification: ${reason}`);
  }
}

/** Gets the command that shows a desktop notification on the given platform (process.platform).
 *  It needs no shell, and passes the text separately from any script, so the text needs no escaping. */
export function getNotifyCommand(platform: string, title: string, message: string):
  { command: string, args: string[], env?: {[name: string]: string} }
{
  if (platform === 'win32') {
    // -EncodedCommand (Base64 of UTF-16) avoids trouble with quotes in the command line
    var encoded = Buffer.from(windowsToastScript, 'utf16le').toString('base64');
    return { command: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      env: { TESTPACK_NOTIFY_TITLE: title, TESTPACK_NOTIFY_MESSAGE: message } };
  } else if (platform === 'darwin') {
    var script = ['on run argv', 'display notification (item 2 of argv) with title (item 1 of argv)', 'end run'];
    return { command: 'osascript', args: script.flatMap(line => ['-e', line]).concat(title, message) };
  } else {
    return { command: 'notify-send', args: ['--', title, message] };
  }
}

// The "reminder" scenario keeps the toast on screen until it is dismissed, but Windows ignores it
// unless the toast has a button. A toast must come from a registered app, so this one uses the ID of
// Windows PowerShell. (powershell.exe is always version 5; newer versions can't load WinRT types.)
const windowsToastScript = `
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml('<toast scenario="reminder"><visual><binding template="ToastGeneric"><text/><text/></binding></visual>' +
  '<actions><action activationType="system" arguments="dismiss" content=""/></actions></toast>')
$texts = $xml.GetElementsByTagName('text')
[void]$texts.Item(0).AppendChild($xml.CreateTextNode($env:TESTPACK_NOTIFY_TITLE))
[void]$texts.Item(1).AppendChild($xml.CreateTextNode($env:TESTPACK_NOTIFY_MESSAGE))
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'
$toast = New-Object Windows.UI.Notifications.ToastNotification $xml
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
`;
