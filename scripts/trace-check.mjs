import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const specPath = path.join(root, 'docs', 'SPEC.md');
const tracePath = path.join(root, 'docs', 'TRACE.md');

if (!fs.existsSync(specPath)) {
  console.error('[trace:check] Missing docs/SPEC.md');
  process.exit(1);
}
if (!fs.existsSync(tracePath)) {
  console.error('[trace:check] Missing docs/TRACE.md');
  process.exit(1);
}

const specText = fs.readFileSync(specPath, 'utf8');
const specIds = [];
const reqRegex = /\*\*([A-Z0-9]+-\d+)(?:\s+[^*]+)?\*\*/g;
for (const match of specText.matchAll(reqRegex)) {
  const id = match[1];
  if (id && !specIds.includes(id)) {
    specIds.push(id);
  }
}

const traceText = fs.readFileSync(tracePath, 'utf8');
const rows = new Map();
const validStatuses = new Set(['todo', 'doing', 'pass', 'blocked']);
const errors = [];

for (const rawLine of traceText.split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line.startsWith('|')) continue;
  const cols = line
    .split('|')
    .slice(1, -1)
    .map((c) => c.trim());
  if (cols.length !== 5) continue;
  const [reqId, filesCell, testsCell, evidenceCell, status] = cols;
  if (!reqId || reqId === 'REQ-ID' || /^-+$/.test(reqId)) continue;
  if (rows.has(reqId)) {
    errors.push(`Duplicate REQ-ID in TRACE.md: ${reqId}`);
  }
  if (!validStatuses.has(status)) {
    errors.push(`Invalid status "${status}" for ${reqId}`);
  }
  rows.set(reqId, { filesCell, testsCell, evidenceCell, status });
}

for (const id of specIds) {
  if (!rows.has(id)) {
    errors.push(`Missing REQ-ID in docs/TRACE.md: ${id}`);
  }
}

for (const id of rows.keys()) {
  if (!specIds.includes(id)) {
    errors.push(`Unknown REQ-ID in docs/TRACE.md (not in SPEC.md): ${id}`);
  }
}

function extractPaths(cell) {
  if (!cell || cell === '-') return [];
  const results = [];
  for (const m of cell.matchAll(/`([^`]+)`/g)) {
    const token = m[1]?.trim();
    if (!token) continue;
    // Strip optional line/anchor/symbol suffixes like file.ts#L10 or file.rs::test_name
    const clean = token.split('#')[0].split('::')[0].trim();
    if (clean.includes('/') || clean.includes('.')) {
      results.push(clean);
    }
  }
  return results;
}

const counts = { todo: 0, doing: 0, pass: 0, blocked: 0 };

for (const [id, row] of rows.entries()) {
  if (counts[row.status] !== undefined) {
    counts[row.status] += 1;
  }
  if (row.status === 'pass') {
    const filePaths = extractPaths(row.filesCell);
    const testPaths = extractPaths(row.testsCell);
    const evidencePaths = extractPaths(row.evidenceCell);
    if (filePaths.length === 0) {
      errors.push(`${id} is marked pass but has no code/doc file listed`);
    }
    if (testPaths.length === 0) {
      errors.push(`${id} is marked pass but has no test file/command listed`);
    }
    if (evidencePaths.length === 0) {
      errors.push(`${id} is marked pass but has no evidence file listed`);
    }
    for (const p of [...filePaths, ...testPaths, ...evidencePaths]) {
      // Ignore npm/pnpm commands inside backticks if any slipped through
      if (p.startsWith('pnpm ') || p.startsWith('cargo ')) continue;
      const full = path.resolve(root, p);
      if (!fs.existsSync(full)) {
        errors.push(`${id} references non-existent path: ${p}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`[trace:check] FAILED with ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(
  `[trace:check] OK — ${specIds.length} REQ-IDs verified (pass=${counts.pass}, doing=${counts.doing}, todo=${counts.todo}, blocked=${counts.blocked})`,
);
