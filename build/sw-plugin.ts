import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

const EXCLUDE = new Set(['sw.js', 'CNAME']);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Builds the R36 shell list and version from what is on disk after the build and writes dist/sw.js. */
export function shellManifest(outDir: string): { shell: string[]; version: string } {
  const files = walk(outDir)
    .map((p) => '/' + relative(outDir, p).split(sep).join('/'))
    .filter((p) => !EXCLUDE.has(p.slice(1)))
    .sort();
  const hash = createHash('sha256');
  for (const f of files) {
    hash.update(f);
    hash.update('\0');
    hash.update(readFileSync(join(outDir, f)));
    hash.update('\0');
  }
  return { shell: ['/', ...files], version: hash.digest('hex').slice(0, 12) };
}

export function serviceWorker(template = 'src/sw/sw.template.js'): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'haterz-sw',
    apply: 'build',
    configResolved(c) {
      config = c;
    },
    // closeBundle runs after Vite has copied public/, so the list sees every file that ships.
    closeBundle() {
      const outDir = join(config.root, config.build.outDir);
      const { shell, version } = shellManifest(outDir);
      const src = readFileSync(join(config.root, template), 'utf8')
        .replace('__VERSION__', JSON.stringify(version))
        .replace('__SHELL__', JSON.stringify(shell));
      writeFileSync(join(outDir, 'sw.js'), src);
    },
  };
}
