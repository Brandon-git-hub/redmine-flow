/**
 * Regenerate the README screenshots in docs/images/ from the fictional sample data in mock-data.js.
 *
 *   node docs/screenshots/make.js            render + privacy check + screenshots
 *   node docs/screenshots/make.js --check    privacy check only (no screenshots)
 *
 * Privacy check: before anything is written, the sample data and rendered pages are scanned for
 * private terms taken from the local (uncommitted) .env:
 *   PRIVATE_TERMS=word1,word2,...   any text that must never appear (company, people, hosts...)
 *   MONTHLY_GROUP_PATTERN=...       your real subject codes (the same regex the monthly report uses)
 * A match aborts the run, so real data cannot slip into the public images.
 *
 * Needs: vscode-extension/dist built, Microsoft Edge or Google Chrome, VS Code (for its codicon font).
 */
'use strict';

const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const SHOTS = [
  { name: 'sidebar', width: 562, height: 522 },
  { name: 'detail', width: 1000, height: 1460 },
  { name: 'review', width: 1000, height: 1040 },
];

function readEnv(file) {
  const env = {};
  if (!fs.existsSync(file)) return env;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
  }
  return env;
}

/** Return a list of "file: term" hits for private terms found in the given files. */
function privacyHits(files) {
  const env = { ...readEnv(path.join(ROOT, '.env')), ...process.env };
  const terms = (env.PRIVATE_TERMS || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const patterns = terms.map((t) => ({ label: t, re: new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }));
  if (env.MONTHLY_GROUP_PATTERN) {
    patterns.push({ label: 'MONTHLY_GROUP_PATTERN', re: new RegExp(env.MONTHLY_GROUP_PATTERN, 'i') });
  }
  if (!patterns.length) {
    console.warn('privacy check: no PRIVATE_TERMS / MONTHLY_GROUP_PATTERN in .env, nothing to compare against');
  }
  const hits = [];
  for (const file of files) {
    // Drop embedded data URIs (fonts, images): only readable text matters.
    const text = fs.readFileSync(file, 'utf8').replace(/data:[^"')\s]+/g, '');
    for (const { label, re } of patterns) {
      const m = re.exec(text);
      if (m) hits.push(`${file.startsWith(ROOT) ? path.relative(ROOT, file) : path.basename(file)}: "${m[0]}" (${label})`);
    }
  }
  return hits;
}

function findBrowser() {
  const candidates = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Microsoft Edge or Google Chrome is required');
  return found;
}

function main() {
  const checkOnly = process.argv.includes('--check');
  if (!fs.existsSync(path.join(ROOT, 'vscode-extension/dist/extension.js'))) {
    throw new Error('vscode-extension/dist is missing: build the extension first');
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rmflow-shots-'));
  try {
    execFileSync(process.execPath, [path.join(__dirname, 'render.js'), workDir], { stdio: 'inherit' });

    const scanned = [
      path.join(__dirname, 'mock-data.js'),
      ...SHOTS.map((s) => path.join(workDir, `${s.name}.html`)),
    ];
    const hits = privacyHits(scanned);
    if (hits.length) {
      console.error('privacy check FAILED, private terms found (screenshots not written):');
      for (const h of hits) console.error(`  ${h}`);
      process.exitCode = 1;
      return;
    }
    console.log('privacy check passed');
    if (checkOnly) return;

    const imagesDir = path.join(ROOT, 'docs/images');
    fs.mkdirSync(imagesDir, { recursive: true });
    const browser = findBrowser();
    for (const shot of SHOTS) {
      const out = path.join(imagesDir, `${shot.name}.png`);
      execFileSync(
        browser,
        [
          '--headless=new',
          '--disable-gpu',
          '--hide-scrollbars',
          '--force-device-scale-factor=1',
          `--window-size=${shot.width},${shot.height}`,
          `--screenshot=${out}`,
          'file:///' + path.join(workDir, `${shot.name}.html`).replace(/\\/g, '/'),
        ],
        { stdio: 'ignore' }
      );
      console.log(`wrote ${path.relative(ROOT, out)}`);
    }
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main();
