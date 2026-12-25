// The car's own drawing code in the page's bundle (spec: the dashboard editor's live picture). The engine that draws
// the cluster in the car, shared/hud.js with its shaders, fonts and the kit's decoding, is plain CommonJS for Node 8.
// The page runs the same files, not a copy: this plugin serves them as modules of the bundle, under names of its own:
//
//   car:rig      src/dash/car/rig.cjs, one car for one picture (it requires the engine)
//   car:world    src/dash/car/world.cjs, the clock, the timers, Buffer
//   car:client   src/dash/car/client.cjs, where the drawing goes
//   car:pack     src/dash/car/pack.cjs, the fetched font sheets
//   car:files    src/dash/car/files.cjs, Node's fs and path
//   car:dash     shared/dash/index.js, the dashboard file's format: check() and compile()
//   car:templates  the dashboards one begins from: the array of src/dash/templates/t_*.json
//   car:fonts    the font sheets' addresses: { sheets: { big: '/ui/assets/font-big-….json', … }, kit: { bold: … }, notice }
//
// How a file gets in: its text goes, unchanged, into a function that has Node's names as its arguments (module, exports,
// require, Buffer, process, Date, setTimeout…), called at once. No eval, so the page's policy (script-src 'self') holds.
// Its require()s are read from the text and become imports; a file that is not there is left out and the require throws,
// as in Node (the car's code expects that of its optional parts).
//
// What it swaps: STAND_INS below, the parts that talk to the car. The renderer's client is another project's under
// MPL-2.0: the plugin stops the build rather than let it in.
//
// The font sheets are 9 MB in all and a dashboard needs a few, so each is a file of its own, fetched when a layout names
// it. Their licence (OFL) asks for the notice beside them: `notice` is its address, and the page links it.
//
// Plain JavaScript, not TypeScript: vite.config.ts and tools/dash_stage_check.js (Node, no build) both read it.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '../..');
const CAR = join(HERE, 'src/dash/car');
const KIT = join(ROOT, 'kit/runtime');
const PANEL_FONTS = join(ROOT, 'apps/cat_clusters/panel/fonts');
const TEMPLATES = join(HERE, 'src/dash/templates');
const APP_JSON = join(ROOT, 'apps/cat_clusters/app.json');
const NOTICE = join(ROOT, 'apps/cat_clusters/NOTICE');

const NAMES = {
  rig: join(CAR, 'rig.cjs'), world: join(CAR, 'world.cjs'), client: join(CAR, 'client.cjs'), pack: join(CAR, 'pack.cjs'), files: join(CAR, 'files.cjs'),
  dash: join(ROOT, 'shared/dash/index.js'),
};
/** The car's file -> what the page has in its place (each says why at its top). */
export const STAND_INS = {
  [join(ROOT, 'shared/cluster_render_client.js')]: 'client.cjs',
  [join(ROOT, 'shared/waze.js')]: 'waze.cjs',
  [join(ROOT, 'shared/screen.js')]: 'screen.cjs',
  [join(KIT, 'pack.js')]: 'pack.cjs',
  [join(KIT, 'hud_claim.js')]: 'none.cjs',
  [join(KIT, 'readonly-diag.js')]: 'none.cjs',
  [join(KIT, 'dids.js')]: 'none.cjs',
};
/** Node's modules: which of our files has them, and under what name in it (null: the whole of it). */
const BUILTINS = { fs: ['files.cjs', 'fs'], path: ['files.cjs', 'path'], zlib: ['zlib.cjs', null] };
/** The kit's glyph sheets the drawing asks for (a turn's distance, a camera's sign); its Chinese one is not among them. */
const KIT_FONTS = ['bold', 'label'];
const NODE_NAMES = ['Buffer', 'process', 'Date', 'setTimeout', 'setInterval', 'setImmediate', 'clearTimeout', 'clearInterval', 'clearImmediate'];
const PRE = '\0car:';

/** require('x') as the car resolves it, or null: a file that is not there, or a built-in the page has no stand-in for. */
export function resolveCar(spec, from) {
  if (BUILTINS[spec]) return { file: join(CAR, BUILTINS[spec][0]), name: BUILTINS[spec][1] };
  if (spec[0] !== '.') return null;
  // the package puts kit/runtime at ./kit beside the app's files
  let file = spec.startsWith('./kit/') && !from.startsWith(KIT) ? join(KIT, spec.slice(6)) : resolve(dirname(from), spec);
  if (!/\.(js|json|cjs)$/.test(file)) file += '.js';
  if (STAND_INS[file]) return { file: join(CAR, STAND_INS[file]), name: null };
  return existsSync(file) ? { file, name: null } : null;
}

const toId = (file) => PRE + relative(ROOT, file).split('\\').join('/') + (file.endsWith('.js') ? '' : '.js');
const toFile = (id) => {
  const rel = id.slice(PRE.length), bare = join(ROOT, rel);
  return /\.(json|cjs)\.js$/.test(rel) ? bare.slice(0, -3) : bare;
};

/** One of the car's files as a module. */
function wrap(file) {
  const src = readFileSync(file, 'utf8');
  if (/Mozilla Public License|SPDX-License-Identifier:\s*MPL/i.test(src.slice(0, 4000))) throw new Error('vite-car: ' + relative(ROOT, file) + ' is under the MPL and must not go into the page');
  if (file === APP_JSON) {
    // the app's settings are all the engine reads of it; the manifest's other 40 KB stay out, and so do the HUD's
    const settings = JSON.parse(src).settings.filter((s) => !/^h_/.test(s.key));
    return 'export default ' + JSON.stringify({ settings }) + ';\n';
  }
  if (file.endsWith('.json')) return 'export default ' + src + ';\n';
  const deps = [], specs = new Set();
  const re = /\brequire\(\s*'([^'\n]+)'\s*\)/g;
  for (let m = re.exec(src); m; m = re.exec(src)) specs.add(m[1]);
  let head = '', table = '';
  specs.forEach((spec) => {
    const r = resolveCar(spec, file);
    if (!r) return;
    let i = deps.indexOf(r.file);
    if (i < 0) { i = deps.length; deps.push(r.file); head += 'import d' + i + ' from ' + JSON.stringify(toId(r.file)) + ';\n'; }
    table += JSON.stringify(spec) + ': d' + i + (r.name ? '.' + r.name : '') + ', ';
  });
  const world = file === NAMES.world;
  if (!world) head += 'import w from ' + JSON.stringify(toId(NAMES.world)) + ';\n';
  const dir = file.startsWith(KIT) ? '/kit' : '/shared';
  const args = world ? [] : NODE_NAMES.concat('console');
  return head +
    'const module = { exports: {} };\n' +
    'const table = { ' + table + '};\n' +
    'const require = (s) => { if (Object.prototype.hasOwnProperty.call(table, s)) return table[s]; throw new Error("Cannot find module \'" + s + "\'"); };\n' +
    (world ? '' : 'const quiet = { log() {}, info() {}, warn() {}, error() {}, debug() {} };\n') +
    '(function (' + ['module', 'exports', 'require', '__dirname', '__filename'].concat(args).join(', ') + ') {\n' + src + '\n})(' +
    ['module', 'module.exports', 'require', JSON.stringify(dir), JSON.stringify(dir + '/' + basename(file))]
      .concat(world ? [] : NODE_NAMES.map((n) => 'w.' + n), world ? [] : ['quiet']).join(', ') + ');\n' +
    'export default module.exports;\n';
}

/** The notice served beside the font sheets: the app's own, whole, with what it is for on top. */
export function noticeText() {
  return 'The dashboard picture on this page is drawn by the car app\'s own code (Cat Clusters, MIT) with its pre-rendered font\n' +
    'sheets. Below is that app\'s notice: the typefaces are items 3 to 4d, under the SIL Open Font License, its text at the end.\n' +
    'Item 2 is not in this page. The atlas-text shader of item 6 is, unchanged; its source form is shared/shaders.js in\n' +
    'https://github.com/DrStranger/idrive7-apps and the original in the repository named there.\n' +
    'The numbers beside a turn arrow use the kit\'s glyphs of Ubuntu and Ubuntu Sans (Copyright Canonical Ltd.), under the\n' +
    'Ubuntu Font Licence 1.0: https://ubuntu.com/legal/font-licence\n\n' + readFileSync(NOTICE, 'utf8');
}

/** name -> file of every sheet the page may ask for. */
export function fontFiles() {
  const sheets = {}, kit = {};
  readdirSync(PANEL_FONTS).filter((f) => f.endsWith('.json')).sort().forEach((f) => { sheets[f.slice(0, -5)] = join(PANEL_FONTS, f); });
  KIT_FONTS.forEach((n) => { kit[n] = join(KIT, 'fonts', n + '.json'); });
  return { sheets, kit };
}

/** The templates' files, by name. */
export function templateFiles() {
  return readdirSync(TEMPLATES).filter((f) => /^t_[a-z0-9_]+\.json$/.test(f)).sort().map((f) => join(TEMPLATES, f));
}

export default function car() {
  let serving = false;
  return {
    name: 'car',
    enforce: 'pre',
    configResolved(c) { serving = c.command === 'serve'; },
    resolveId(id) {
      if (id.startsWith(PRE)) return id;
      if (!id.startsWith('car:')) return null;
      const name = id.slice(4);
      if (name === 'fonts' || name === 'templates') return PRE + name;
      if (!NAMES[name]) throw new Error('vite-car: no ' + id);
      return toId(NAMES[name]);
    },
    load(id) {
      if (!id.startsWith(PRE)) return null;
      if (id === PRE + 'fonts') {
        const { sheets, kit } = fontFiles();
        const all = [['sheets', sheets, 'font-'], ['kit', kit, 'font-kit-']];
        // in development they come straight from the tree (configureServer below), in the build as hashed files
        const url = (name, file) => (serving ? JSON.stringify('/ui/@car/' + name)
          : 'import.meta.ROLLUP_FILE_URL_' + this.emitFile({ type: 'asset', name, source: file ? readFileSync(file) : noticeText() }));
        return 'export default { ' + all.map(([key, list, pre]) => key + ': { ' + Object.keys(list).map((n) => JSON.stringify(n) + ': ' + url(pre + n + '.json', list[n])).join(', ') + ' }').join(', ') +
          ', notice: ' + url('font-notice.txt', null) + ' };\n';
      }
      if (id === PRE + 'templates') {
        return 'export default [' + templateFiles().map((f) => { this.addWatchFile(f); return JSON.stringify(JSON.parse(readFileSync(f, 'utf8'))); }).join(',\n') + '];\n';
      }
      const file = toFile(id);
      this.addWatchFile(file);
      return wrap(file);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^(?:\/ui)?\/@car\/(font-[a-z0-9_-]+\.(?:json|txt))$/i.exec((req.url || '').split('?')[0]);
        if (!m) { next(); return; }
        const { sheets, kit } = fontFiles(), n = m[1].replace(/^font-/, '').replace(/\.json$/, '');
        const file = n.startsWith('kit-') ? kit[n.slice(4)] : sheets[n];
        if (m[1] === 'font-notice.txt') { res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(noticeText()); return; }
        if (!file) { res.statusCode = 404; res.end(); return; }
        res.setHeader('Content-Type', 'application/json');
        res.end(readFileSync(file));
      });
    },
  };
}
