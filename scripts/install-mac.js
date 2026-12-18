#!/usr/bin/env node
'use strict';

const { execSync, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const root = path.join(__dirname, '..');
const appName = 'Focus Notch.app';
const dest = `/Applications/${appName}`;
const agentLabel = 'com.focusnotch.app';
const agentPath = path.join(os.homedir(), 'Library', 'LaunchAgents', `${agentLabel}.plist`);

function run(command, opts = {}) {
  console.log(`> ${command}`);
  execSync(command, { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...opts.env } });
}

function findBuiltApp() {
  const candidates = [
    path.join(root, 'dist', 'mac-arm64', appName),
    path.join(root, 'dist', 'mac', appName),
    path.join(root, 'dist', 'mac-x64', appName),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function killRunning() {
  spawnSync('launchctl', ['bootout', `gui/${process.getuid()}/${agentLabel}`], { stdio: 'ignore' });
  spawnSync('pkill', ['-f', `${root}/node_modules/electron`], { stdio: 'ignore' });
  spawnSync('pkill', ['-f', 'Focus Notch.app/Contents/MacOS'], { stdio: 'ignore' });
}

function removeBadLoginItems() {
  const script = `
tell application "System Events"
  set victims to {}
  repeat with itemRef in (get every login item)
    try
      set itemPath to path of itemRef as text
      set itemName to name of itemRef as text
      if itemName is "Electron" or itemName is "Focus Notch" or itemPath contains "/node_modules/electron/" then set end of victims to itemRef
    end try
  end repeat
  repeat with itemRef in victims
    delete itemRef
  end repeat
end tell
`;
  spawnSync('osascript', ['-e', script], { stdio: 'ignore' });
}

function adHocSign(appPath) {
  // Local personal install — no Apple Developer ID on this machine.
  run(`codesign --force --deep --sign - "${appPath}"`);
  run(`xattr -cr "${appPath}"`);
  const assess = spawnSync('codesign', ['--verify', '--deep', '--strict', appPath], { encoding: 'utf8' });
  if (assess.status !== 0) {
    console.warn(assess.stderr || assess.stdout || 'codesign verify warned');
  }
}

function writeLaunchAgent(binaryPath) {
  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${agentLabel}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${binaryPath}</string>
    <string>--hidden</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ProcessType</key>
  <string>Interactive</string>
</dict>
</plist>
`;
  fs.mkdirSync(path.dirname(agentPath), { recursive: true });
  fs.writeFileSync(agentPath, plist);
  spawnSync('launchctl', ['bootout', `gui/${process.getuid()}`, agentPath], { stdio: 'ignore' });
  const loaded = spawnSync('launchctl', ['bootstrap', `gui/${process.getuid()}`, agentPath], { encoding: 'utf8' });
  if (loaded.status !== 0) {
    // Older macOS / already loaded
    spawnSync('launchctl', ['load', '-w', agentPath], { stdio: 'ignore' });
  }
  console.log(`LaunchAgent installed: ${agentPath}`);
}

killRunning();
removeBadLoginItems();

// Clear Gatekeeper trash copy if present
const trashApp = path.join(os.homedir(), '.Trash', appName);
if (fs.existsSync(trashApp)) {
  run(`rm -rf "${trashApp}"`);
}

run('npx electron-builder --mac dir --publish never', {
  env: { CSC_IDENTITY_AUTO_DISCOVERY: 'false' },
});

const built = findBuiltApp();
if (!built) {
  console.error('Packaged app not found under dist/');
  process.exit(1);
}

adHocSign(built);
run(`rm -rf "${dest}"`);
run(`ditto "${built}" "${dest}"`);
adHocSign(dest);

const binary = path.join(dest, 'Contents', 'MacOS', 'Focus Notch');
if (!fs.existsSync(binary)) {
  console.error(`Missing binary at ${binary}`);
  process.exit(1);
}

writeLaunchAgent(binary);

console.log(`Installed ${dest}`);
const opened = spawnSync('open', [dest], { encoding: 'utf8' });
if (opened.status !== 0) {
  console.log(`
Gatekeeper may still block unsigned apps.

If macOS says malware / moved to Trash:
1. System Settings → Privacy & Security → scroll to the block note → Open Anyway
2. Or: right-click Focus Notch in Applications → Open → Open
3. Re-run: npm run install:mac

Long-term: Apple Developer ID + notarize removes this.
`);
  process.exit(0);
}
console.log('Opened Focus Notch. Menubar tray should stay; LaunchAgent starts it at login.');
