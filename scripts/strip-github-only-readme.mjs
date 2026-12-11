#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const readmePath = path.resolve(process.cwd(), 'README.md');
const content = fs.readFileSync(readmePath, 'utf8');
const stripped = content.replace(/\n*<!-- github-only:start -->[\s\S]*?<!-- github-only:end -->\n*/g, '\n\n');

if (stripped !== content) {
  fs.writeFileSync(readmePath, stripped.replace(/\n{3,}/g, '\n\n'));
  process.stdout.write('Stripped github-only sections from README.md for npm publish.\n');
}
