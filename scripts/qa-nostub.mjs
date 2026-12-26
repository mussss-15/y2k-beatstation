import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scanRoots = ['apps', 'packages', 'crates'];
const allowedExt = new Set(['.ts', '.tsx', '.js', '.mjs', '.rs', '.css']);

const rules = [
  { name: 'TODO', regex: /\bTODO\b/ },
  { name: 'FIXME', regex: /\bFIXME\b/ },
  { name: 'stub', regex: /\bstub(?:bed|s)?\b/i },
  { name: 'mock', regex: /\bmock(?:ed|s|ing)?\b/i },
  { name: 'coming soon', regex: /coming\s+soon/i },
  { name: 'placeholder-comment', regex: /(?:\/\/|\/\*|\*)\s*.*\bplaceholder\b/i },
  { name: 'ts-ignore', regex: /@ts-ignore/ },
  { name: 'eslint-disable-file', regex: /\/\*\s*eslint-disable\s*\*\// },
  { name: 'unimplemented-rust', regex: /\b(?:todo!|unimplemented!)\s*\(/ },
];

function isTestFile(relPath) {
  return (
    relPath.includes('.test.') ||
    relPath.includes('.spec.') ||
    relPath.includes('/__tests__/') ||
    relPath.startsWith('qa/')
  );
}

const violations = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'target') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (!allowedExt.has(ext)) continue;
      const rel = path.relative(root, full);
      if (isTestFile(rel)) continue;
      const content = fs.readFileSync(full, 'utf8');
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        for (const rule of rules) {
          if (rule.regex.test(line)) {
            violations.push(`${rel}:${i + 1} [${rule.name}] ${line.trim()}`);
          }
        }
      }
    }
  }
}

for (const sub of scanRoots) {
  walk(path.join(root, sub));
}

if (violations.length > 0) {
  console.error(`[qa:nostub] FAILED — found ${violations.length} forbidden pattern(s):`);
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log('[qa:nostub] OK — zero forbidden stub/TODO/FIXME/mock patterns in production code');
