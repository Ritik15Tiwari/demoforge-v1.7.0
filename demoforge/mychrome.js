// "Use my own Chrome": the tool drives a real Chrome window on this computer (real fingerprint, real GPU,
// a profile where you can sign in or pass a captcha once and it is remembered).
// Chrome is started with a remote-debugging port on a profile folder of its own (data/chrome-profile),
// because Chrome refuses remote debugging on the default profile. Your everyday profile is never touched.
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

export const debugPort = () => Number(process.env.CHROME_DEBUG_PORT) || 9222;
export const debugUrl = () => `http://127.0.0.1:${debugPort()}`;

export function findChrome() {
  const env = process.env.CHROME_PATH;
  if (env && fs.existsSync(env)) return env;
  const c = process.platform === 'win32'
    ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).flatMap((b) => [
        path.join(b, 'Google/Chrome/Application/chrome.exe'), path.join(b, 'Microsoft/Edge/Application/msedge.exe')])
    : process.platform === 'darwin'
      ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge'];
  return c.find((p) => fs.existsSync(p)) || null;
}

export async function isOpen() {
  try {
    const r = await fetch(debugUrl() + '/json/version', { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch { return false; }
}

export const hasScreen = () => process.platform !== 'linux' || !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);

// Starts Chrome (if it is not already listening) and waits until it answers
export async function openMyChrome(dataDir) {
  if (await isOpen()) return { already: true };
  if (!hasScreen()) throw Object.assign(new Error('This computer has no screen to open Chrome on (the tool is running on a server). Run the tool on your own computer to use this option.'), { status: 400 });
  const exe = findChrome();
  if (!exe) throw Object.assign(new Error('Google Chrome or Microsoft Edge was not found. Install it, or set CHROME_PATH in .env to its full path.'), { status: 400 });
  const profile = path.join(dataDir, 'chrome-profile');
  fs.mkdirSync(profile, { recursive: true });
  const p = spawn(exe, [`--remote-debugging-port=${debugPort()}`, '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check'], { detached: true, stdio: 'ignore' });
  p.unref();
  for (let i = 0; i < 30; i++) {
    if (await isOpen()) return { already: false };
    await new Promise((r) => setTimeout(r, 500));
  }
  throw Object.assign(new Error('Chrome started but did not answer. If a Chrome window is already open from another profile, close it and try again.'), { status: 500 });
}
