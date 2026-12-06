#!/usr/bin/env node
/**
 * License policy check (DECISIONS.md D-014).
 *
 * - Production dependencies (shipped in the web bundle or the server image) must use an allowed
 *   license, unless listed in license-exceptions.json with scope "prod".
 * - Development-only dependencies with another license must be listed in license-exceptions.json.
 * - Exceptions whose `approved` field is "pending" are printed so the human can approve them.
 *
 * Exit code 1 on any unlisted violation.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ALLOWED = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD']);

/** Accepts plain SPDX ids and simple expressions: "(A OR B)" needs one allowed, "A AND B" needs all. */
function isAllowed(expression) {
  const expr = expression.replace(/[()]/g, '').trim();
  if (/ OR /i.test(expr)) return expr.split(/ OR /i).some((part) => isAllowed(part));
  if (/ AND /i.test(expr)) return expr.split(/ AND /i).every((part) => isAllowed(part));
  return ALLOWED.has(expr);
}

function listLicenses(prodOnly) {
  const args = ['licenses', 'list', '--json', '-r', ...(prodOnly ? ['--prod'] : [])];
  const out = execFileSync('pnpm', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const byLicense = JSON.parse(out);
  // Keyed by name + license: different versions of one package can carry different licenses.
  const packages = new Map();
  for (const [license, entries] of Object.entries(byLicense)) {
    for (const entry of entries) {
      packages.set(`${entry.name} ${license}`, {
        name: entry.name,
        license,
        versions: entry.versions ?? [],
      });
    }
  }
  return packages;
}

function matches(pattern, name) {
  return pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : pattern === name;
}

const exceptions = JSON.parse(
  readFileSync(new URL('../license-exceptions.json', import.meta.url), 'utf8'),
);
const findException = (name, license) =>
  Object.entries(exceptions.packages).find(
    ([pattern, rule]) => matches(pattern, name) && rule.license === license,
  );

const prod = listLicenses(true);
const all = listLicenses(false);
const violations = [];
const pending = new Map();
const used = new Set();

for (const [key, { name, license, versions }] of all) {
  if (isAllowed(license)) continue;
  const scope = prod.has(key) ? 'prod' : 'dev';
  const exception = findException(name, license);
  if (!exception || (scope === 'prod' && exception[1].scope !== 'prod')) {
    violations.push(`${name}@${versions.join('|')} (${license}, ${scope})`);
    continue;
  }
  used.add(exception[0]);
  if (exception[1].approved === 'pending') pending.set(exception[0], exception[1]);
}

const total = all.size;
console.log(`Checked ${total} packages (${prod.size} production).`);
if (pending.size > 0) {
  console.log('\nExceptions awaiting human approval:');
  for (const [pattern, rule] of pending) {
    console.log(`  - ${pattern} (${rule.license}, ${rule.scope}): ${rule.reason}`);
  }
}
const unused = Object.keys(exceptions.packages).filter((p) => !used.has(p));
if (unused.length > 0) console.log(`\nUnused exceptions (safe to remove): ${unused.join(', ')}`);
if (violations.length > 0) {
  console.error('\nDisallowed licenses (add an exception with a reason, or replace the package):');
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}
console.log('\nLicense policy: OK');
