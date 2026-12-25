// The editor's own arithmetic (server/web/src/dash/edit/*.ts) for tools/dash_edit_check.js: built as the site builds it and written to the file
// named on the command line, so that the check can call it in Node. Not for use by itself.
import { mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), WEB = join(ROOT, 'server/web');
const { build } = await import(pathToFileURL(join(process.env.DASH_WEB_MODULES || join(WEB, 'node_modules'), 'vite/dist/node/index.js')).href);
const { default: car } = await import(pathToFileURL(join(WEB, 'vite-car.js')).href);
const PARTS = ['doc', 'when', 'geometry', 'history', 'fix', 'catalog', 'saver', '../api', '../../lib/fresh'];

const out = mkdtempSync(join(tmpdir(), 'dash_edit_page_'));
try {
  const entry = {
    name: 'entry',
    resolveId: (id) => (id === 'edit-entry' ? '\0edit-entry' : null),
    load: (id) => (id === '\0edit-entry' ? PARTS.map((n) => `export * as ${n.split('/').pop()} from ${JSON.stringify(join(WEB, 'src/dash/edit', n + '.ts'))};`).join('\n') +
      "\nexport { default as dash } from 'car:dash';\nexport { default as templates } from 'car:templates';" : null),
  };
  await build({
    root: WEB, configFile: false, resolve: { alias: { '@': join(WEB, 'src'), react: join(process.env.DASH_WEB_MODULES || join(WEB, 'node_modules'), 'react') } }, envFile: false, logLevel: 'error', base: '/ui/', publicDir: false, plugins: [entry, car()],
    build: { outDir: out, emptyOutDir: true, reportCompressedSize: false, rolldownOptions: { input: { edit: 'edit-entry' }, preserveEntrySignatures: 'strict', output: { entryFileNames: 'edit.mjs', format: 'es' } } },
  });
  copyFileSync(join(out, 'edit.mjs'), process.argv[2]);
} finally { rmSync(out, { recursive: true, force: true }); }
