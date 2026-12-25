// The page's side of tools/dash_stage_check.js (which says what is compared and starts this): builds the engine as the
// site's build does (server/web/vite-car.js, minified), loads the bundle here in Node and plays the same drives in it.
// Prints one JSON for the check. Not for use by itself.
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..'), WEB = join(ROOT, 'server/web');
const { games, play } = createRequire(import.meta.url)('./dash_stage_check.js');
const { build } = await import(pathToFileURL(join(process.env.DASH_WEB_MODULES || join(WEB, 'node_modules'), 'vite/dist/node/index.js')).href);
const { default: car, fontFiles } = await import(pathToFileURL(join(WEB, 'vite-car.js')).href);

const out = mkdtempSync(join(tmpdir(), 'dash_stage_page_'));
try {
  // engine.ts whole (its sheetsOf() decides what is fetched), and the modules a test needs by their names
  const entry = {
    name: 'entry',
    resolveId: (id) => (id === 'stage-entry' ? '\0stage-entry' : null),
    load: (id) => (id === '\0stage-entry' ? ['world', 'rig', 'client', 'pack', 'files', 'fonts'].map((n) => `export { default as ${n} } from 'car:${n}';`).join('\n') +
      `\nexport { sheetsOf } from ${JSON.stringify(join(WEB, 'src/dash/engine.ts'))};` : null),
  };
  const plugin = car(), read = new Set(['apps/cat_clusters/NOTICE']);
  Object.values(fontFiles()).forEach((l) => Object.values(l).forEach((f) => read.add(relative(ROOT, f))));
  const watch = { name: 'read', moduleParsed(m) { const f = /^\0car:(.+\.(?:json|cjs|js))$/.exec(m.id); if (f) read.add(f[1].replace(/\.(json|cjs)\.js$/, '.$1')); } };
  await build({
    root: WEB, configFile: false, envFile: false, logLevel: 'error', base: '/ui/', publicDir: false, plugins: [entry, plugin, watch],
    build: { outDir: out, emptyOutDir: true, assetsInlineLimit: 0, reportCompressedSize: false, rolldownOptions: { input: { engine: 'stage-entry' }, preserveEntrySignatures: 'strict', output: { entryFileNames: 'engine.mjs', format: 'es' } } },
  });
  const text = readFileSync(join(out, 'engine.mjs'), 'utf8');
  const m = await import(pathToFileURL(join(out, 'engine.mjs')).href);

  // the sheets as the page gets them: the built files, by the addresses in the bundle
  const at = (url) => join(out, 'assets', basename(url));
  const missed = new Set(), kit = new Set();
  const played = games(process.argv.slice(2)).map((g) => {
    const need = m.sheetsOf(g.layout);
    need.sheets.forEach((n) => m.pack.put('fonts/' + n + '.json', JSON.parse(readFileSync(at(m.fonts.sheets[n]), 'utf8'))));
    need.kit.forEach((n) => { kit.add(n); m.files.put('/kit/fonts/' + n + '.json', readFileSync(at(m.fonts.kit[n]), 'utf8')); });
    const r = play(g, { world: m.world, Rig: m.rig, ClusterRender: m.client.ClusterRender, put: (n, t) => m.files.put('/data/layouts/' + n + '.json', t), dataDir: '/data', step: 1000 / 60 });
    m.pack.missed.forEach((x) => missed.add(g.name + ': ' + x));
    m.pack.missed.clear();
    return r;
  });

  const { sheets, kit: kitFiles } = fontFiles(), wrong = [];
  for (const [list, urls] of [[sheets, m.fonts.sheets], [kitFiles, m.fonts.kit]]) for (const [n, f] of Object.entries(list)) if (!urls[n] || !readFileSync(at(urls[n])).equals(readFileSync(f))) wrong.push(n);
  // the client's own words, asked of the text (a renamed module would pass a look at the names alone)
  const strangers = [];
  for (const f of ['shared/cluster_render_client.js', 'shared/waze.js', 'shared/woc_ctl.js', 'kit/runtime/readonly-diag.js', 'kit/runtime/dids.js', 'kit/runtime/signals.js']) {
    const said = (readFileSync(join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '').match(/'[^'\n\\]{24,}'/g) || []).map((x) => x.slice(1, -1)).filter((x) => !/^de\.bmw\./.test(x));
    const here = said.filter((x) => text.includes(x));
    if (here.length) strangers.push(f + ' (' + here[0] + ')');
  }
  let refuses = false;
  try { plugin.load.call({ addWatchFile() {} }, '\0car:shared/cluster_render_client.js'); } catch (e) { refuses = /MPL/.test(String(e)); }
  const notice = readFileSync(at(m.fonts.notice), 'utf8');
  process.stdout.write(JSON.stringify({
    games: played, missed: [...missed], strangers, refuses, modules: (text.match(/Cannot find module/g) || []).length,
    words: [/\beval\(/, /new Function\b/, /blob:/].filter((r) => r.test(text)).map(String),
    read: [...read].map((f) => f.split('\\').join('/')), sheets: wrong, sheetCount: Object.keys(sheets).length + Object.keys(kitFiles).length,
    notice: /SIL OPEN FONT LICENSE Version 1\.1/.test(notice) && ['Barlow', 'Michroma', 'Orbitron', 'DSEG7', 'Outfit', 'Roboto Condensed', 'Ubuntu'].every((n) => notice.includes(n)),
    size: text.length, gz: gzipSync(text, { level: 9 }).length, files: readdirSync(join(out, 'assets')).length,
  }));
} finally { rmSync(out, { recursive: true, force: true }); }
