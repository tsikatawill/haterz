import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from 'vitest';

const root = join(__dirname, '..', '..');

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

const srcFiles = () => files(join(root, 'src')).filter((f) => /\.(ts|tsx|js)$/.test(f));

function grep(re: RegExp): string[] {
  const hits: string[] = [];
  for (const f of srcFiles()) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (re.test(line)) hits.push(`${f}:${i + 1}: ${line.trim()}`);
    });
  }
  return hits;
}

test('src exists', () => {
  expect(srcFiles().length).toBeGreaterThan(0);
});

test('no HTML-injection sinks in src', () => {
  expect(grep(/innerHTML|outerHTML|insertAdjacentHTML|dangerouslySetInnerHTML|document\.write|\beval\(|new Function/)).toEqual([]);
});

test('no <form> elements or name= attributes in src', () => {
  expect(grep(/<form\b|\bname=/)).toEqual([]);
});

test('index.html has no inline script, style element or style attribute', () => {
  const html = readFileSync(join(root, 'index.html'), 'utf8');
  expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
  expect(html).not.toMatch(/<style\b/);
  expect(html).not.toMatch(/\bstyle=/);
});

test('only the allowed haterz: keys and lock names appear in src', () => {
  const allowed = new Set(['haterz:data', 'haterz:checkpoint', 'haterz:state', 'haterz:session']);
  const found = new Set<string>();
  for (const f of srcFiles()) {
    for (const m of readFileSync(f, 'utf8').matchAll(/['"`](haterz:[a-z]+)['"`]/g)) found.add(m[1]);
  }
  for (const k of found) expect(allowed.has(k), k).toBe(true);
});

test('review I4 (§9): only the deploy job holds deploy credentials; the build job (npm ci, build plugins) does not', () => {
  const yml = readFileSync(new URL('../../.github/workflows/pages.yml', import.meta.url), 'utf8');
  const [top, jobs] = yml.split(/^jobs:\s*$/m);
  const build = jobs.split(/^  deploy:\s*$/m)[0];
  const deploy = jobs.split(/^  deploy:\s*$/m)[1];
  expect(top).toMatch(/^permissions:\s*\n\s+contents: read\s*$/m);
  for (const part of [top, build]) {
    expect(part).not.toContain('pages: write');
    expect(part).not.toContain('id-token: write');
  }
  expect(deploy).toContain('pages: write');
  expect(deploy).toContain('id-token: write');
});
