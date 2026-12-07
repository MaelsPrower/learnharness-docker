import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const directory = path.resolve(process.argv[2] ?? '.build/docker-evidence');
const read = name => existsSync(path.join(directory, name)) ? JSON.parse(readFileSync(path.join(directory, name), 'utf8')) : undefined;
const smoke = read('container-check.json');
const scan = read('trivy.json');
const vulnerabilities = scan?.Results?.flatMap(result => result.Vulnerabilities ?? []) ?? [];
const secrets = scan?.Results?.flatMap(result => result.Secrets ?? []) ?? [];
const high = vulnerabilities.filter(item => item.Severity === 'HIGH').length;
const critical = vulnerabilities.filter(item => item.Severity === 'CRITICAL').length;
const fixes = [...new Set(vulnerabilities.filter(item => item.FixedVersion).map(item => [item.PkgName, item.InstalledVersion, item.FixedVersion].join(' | ')))].sort();
const clean = value => String(value).replace(/[\r\n]/g, ' ');
const lines = [
  '# Docker check', '',
  `- Source revision: ${smoke?.revision ?? 'see source-revision.txt'}`,
  `- Image ID: ${smoke?.imageId ?? 'unavailable'}`,
  `- Container smoke: ${smoke ? (smoke.passed ? 'PASS' : 'FAIL') : 'not completed'}`,
  ...(smoke?.error ? [`- Smoke error: ${clean(smoke.error)}`] : []),
  ...(smoke?.stoppedState ? [`- SIGTERM exit: ${smoke.stoppedState.ExitCode}; OOM: ${smoke.stoppedState.OOMKilled}; stop: ${smoke.stopMs} ms`] : []),
  scan ? `- Trivy: ${high} HIGH, ${critical} CRITICAL package findings; ${new Set(vulnerabilities.map(item => item.VulnerabilityID)).size} unique CVEs; ${secrets.length} secrets` : '- Trivy report unavailable; scan is not confirmed',
  ...(scan ? [`- Findings without a reported fixed version: ${vulnerabilities.filter(item => !item.FixedVersion).length}`] : []),
  `- CycloneDX SBOM: ${existsSync(path.join(directory, 'sbom.cdx.json')) ? 'saved' : 'unavailable'}`,
  '- No image was pushed to a registry.', '',
];
if (fixes.length) {
  lines.push('## Reported fixed versions', '', '| Package | Installed | Fixed |', '| --- | --- | --- |');
  for (const fix of fixes) lines.push(`| ${clean(fix)} |`);
  lines.push('');
}
lines.push('HIGH/CRITICAL findings, including unfixed entries, keep the scan gate red. See trivy.json and sbom.cdx.json for full evidence.', '');
const markdown = lines.join('\n');
writeFileSync(path.join(directory, 'summary.md'), markdown);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
console.log(markdown);
