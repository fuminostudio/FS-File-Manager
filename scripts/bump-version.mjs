import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = process.cwd();
const versionPath = path.join(root, 'version.json');
const pkgPath = path.join(root, 'package.json');

const versionData = JSON.parse(fs.readFileSync(versionPath, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

function tagExists(tag) {
  try {
    const out = execSync(`git tag -l "${tag}"`, { encoding: 'utf8' }).trim();
    return out === tag;
  } catch {
    return false;
  }
}

function parseSemver(ver) {
  const clean = String(ver).replace(/^v/, '');
  const parts = clean.split('.').map((n) => Number.parseInt(n, 10));
  return {
    major: Number.isFinite(parts[0]) ? parts[0] : 0,
    minor: Number.isFinite(parts[1]) ? parts[1] : 10,
    patch: Number.isFinite(parts[2]) ? parts[2] : 0,
  };
}

const current = versionData.version || pkg.version || '0.10.0';
const currentTag = `v${current}`;
const forceBump = process.argv.includes('--force');

let nextVersion = current;
let nextBuildNumber = Number.isInteger(versionData.buildNumber) ? versionData.buildNumber : 1000;
let bumped = false;

if (forceBump || tagExists(currentTag)) {
  const { major, minor, patch } = parseSemver(current);
  nextVersion = `${major}.${minor}.${patch + 1}`;
  nextBuildNumber += 1;
  bumped = true;
}

// Compute monotonic Android versionCode from semver + buildNumber guard
const { major, minor, patch } = parseSemver(nextVersion);
const semverCode = major * 100000 + minor * 1000 + patch;
const versionCode = Math.max(semverCode, nextBuildNumber);

versionData.version = nextVersion;
versionData.buildNumber = versionCode;
pkg.version = nextVersion;

fs.writeFileSync(versionPath, `${JSON.stringify(versionData, null, 2)}\n`, 'utf8');
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

// Export outputs for GitHub Actions if running in CI
if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    [
      `version=${nextVersion}`,
      `tag=v${nextVersion}`,
      `version_code=${versionCode}`,
      `bumped=${bumped}`,
    ].join('\n') + '\n',
    'utf8'
  );
}

console.log(
  `FS File Manager version: v${nextVersion} (versionCode: ${versionCode}, bumped: ${bumped})`
);
