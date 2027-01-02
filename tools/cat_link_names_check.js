#!/usr/bin/env node
'use strict';
/**
 * cat_link_names_check.js - Cat Link cannot draw on the instrument cluster or the HUD, command the map or send on the diagnostic link: none of what could is in it.
 * kit/tools/build.py runs it before it packs anything and stops when it is red.
 *
 *   node tools/cat_link_names_check.js [--list]      --list: the shared files that it loads (for the Store's entry)
 *
 * app.json: no signal of the diagnostic link, no shared file of those below. The code: every require is a plain './name' of a file that is there and listed, followed to
 * the end through shared/ and the kit's own files; none of the names is reached, none stands in the app's own code. No listed file is left unused. Of Node's own modules
 * only those of BUILTIN: none that starts a program or a thread, or runs a text as code (child_process, cluster, worker_threads, vm, ...); no path but './name'.
 * Then the same with each of the names put in, one way after the other: each must be refused. It reads the code and does not run it: it keeps an honest hand from a mistake.
 * A name that is made while the app runs (['a', 'b'].join('_') as a path of a socket) it does not see.
 */
const fs = require('fs');
const path = require('path');

const ROOT = process.env.ROOT || path.join(__dirname, '..'), APP = path.join(ROOT, 'apps', 'cat_link');
/** The files that draw, command the map, claim the HUD, or ask the car's units; the kit packs its own three into every app, so only a require of them counts. */
const NEVER = ['cluster_render_client', 'woc_ctl', 'hud_claim', 'screen', 'hud', 'hud_extras', 'waze', 'cam_draw', 'cams_show', 'helper_link', 'store_link', 'kit/diag', 'kit/readonly-diag', 'kit/hud_claim', 'kit/renderd', 'kit/sgbd'];
const WORDS = /InternalTasu|sendTasu|cluster[-_]render|render\.sock|woc_ctl|waze-on-cluster\.sock|hud_claim|mgu-hud|hud-extras|\.\/screen\b/;

/** Node's own that Cat Link and the shared files it takes ask for. */
const BUILTIN = ['crypto', 'dns', 'fs', 'https', 'net', 'path', 'tls', 'url', 'zlib'];
/** A name of one that may not be: also by another way than require. */
const KIN = /^(child_process|worker_threads|execFile|execFileSync|execSync|spawn|spawnSync)$/;
/** shared/plain_file.js looks for the kit in the repository when it is not packed with it. */
const REPO_KIT = /^\.\.\/kit\/runtime\//;

/** In shared/ too: nothing that sends on the diagnostic link or to the drawing engine. */
const LINK = /InternalTasu|sendTasu|render\.sock|waze-on-cluster\.sock|mgu-hud/;

const LOAD = /function load\(name\) \{ try \{ return require\(name\); \} catch \(e\) \{ return null; \} \}/;

/** The code in its parts, comments left out: { k: 'str' (v: what it says) | 'tpl' (a template with something put in) | 're' | 'id' | 'num' | 'p' (one sign), v }. */
function parts(t) {
    const out = [], open = [], esc = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '' };
    let i = 0;
    // what stands in a template's ${...} is code like any other
    const hole = (from) => { let n = 1, j = from; for (; j < t.length && n; j++) { if (t[j] === '{') n++; else if (t[j] === '}') n--; else if (/['"`]/.test(t[j])) { const q = t[j]; for (j++; j < t.length && t[j] !== q; j++) if (t[j] === '\\') j++; } } return t.slice(from, j - 1); };
    const str = (q) => {
        let v = '', holes = false;
        const inner = [];
        for (i++; i < t.length && t[i] !== q; i++) {
            if (t[i] === '$' && t[i + 1] === '{' && q === '`') { const code = hole(i + 2); holes = true; inner.push({ k: 'p', v: ';' }, ...parts(code), { k: 'p', v: ';' }); i += code.length + 2; continue; }
            if (t[i] !== '\\') { v += t[i]; continue; }
            i++;
            const m = /^(?:x([0-9a-f]{2})|u([0-9a-f]{4})|u\{([0-9a-f]+)\})/i.exec(t.slice(i, i + 12));
            if (m) { v += String.fromCodePoint(parseInt(m[1] || m[2] || m[3], 16)); i += m[0].length - 1; } else v += esc[t[i]] === undefined ? t[i] : esc[t[i]];
        }
        i++;
        out.push({ k: holes ? 'tpl' : 'str', v }, ...inner);
    };
    while (i < t.length) {
        const c = t[i], last = out[out.length - 1];
        if (/\s/.test(c)) i++;
        else if (c === '/' && t[i + 1] === '/') { while (i < t.length && t[i] !== '\n') i++; }
        else if (c === '/' && t[i + 1] === '*') { const e = t.indexOf('*/', i + 2); i = e < 0 ? t.length : e + 2; }
        else if (c === '#' && i === 0) { while (i < t.length && t[i] !== '\n') i++; }
        else if (c === '"' || c === "'" || c === '`') str(c);
        else if (/[A-Za-z_$\\]/.test(c)) { const m = /^(?:[\w$]|\\u\{[0-9a-fA-F]+\}|\\u[0-9a-fA-F]{4}|\\)+/.exec(t.slice(i, i + 400))[0]; out.push({ k: 'id', v: m }); i += m.length; }
        else if (/\d/.test(c)) { const m = /^[\w.]+/.exec(t.slice(i, i + 80))[0]; out.push({ k: 'num', v: m }); i += m.length; }
        else if (c === '/' && (!last || (last.k === 'p' && !/[)\]}]/.test(last.v)) || last.ctl || (last.k === 'id' && /^(return|typeof|case|in|of|delete|void|throw|else|do)$/.test(last.v)))) {
            let set = false, j = i + 1;
            for (; j < t.length && t[j] !== '\n' && (set || t[j] !== '/'); j++) { if (t[j] === '\\') j++; else if (t[j] === '[') set = true; else if (t[j] === ']') set = false; }
            out.push({ k: 're', v: t.slice(i, j + 1) }); i = j + 1;
        } else {
            // (after `if (...)` a stroke begins a regular expression, after another `)` it divides)
            if (c === '(') open.push(!!last && last.k === 'id' && /^(if|while|for|with)$/.test(last.v));
            out.push({ k: 'p', v: c, ctl: c === ')' && open.pop() === true }); i++;
        }
    }
    // 'a' + 'b' is one word
    for (let j = 1; j < out.length - 1; j++) if (out[j].v === '+' && out[j].k === 'p' && out[j - 1].k === 'str' && out[j + 1].k === 'str') { out[j - 1] = { k: 'str', v: out[j - 1].v + out[j + 1].v }; out.splice(j, 2); j--; }
    return out;
}
/** Every require (and, where load() is shared/'s helper, every load) by its plain name; what is not one: null. A way round require: its word. */
function asks(t) {
    const p = parts(t.replace(LOAD, '')), helper = LOAD.test(t), out = [];
    p.forEach((x, i) => {
        // (a text counts where it is a key: [...])
        if ((x.k === 'id' || (x.k === 'str' && p[i - 1] && p[i - 1].v === '[' && p[i + 1] && p[i + 1].v === ']')) && /^(eval|Function|createRequire|mainModule|dlopen|_load|_resolveFilename|_extensions|binding|_linkedBinding|constructor|children|globalThis|module)$/.test(x.v)) {
            // `module.exports`, a class's own constructor(...) {, this.constructor and this._load are no way round
            const call = p[i - 1] && p[i - 1].v !== '.' && p[i + 1] && p[i + 1].v === '(', its = p[i - 1] && p[i - 1].v === '.' && p[i - 2] && p[i - 2].v === 'this' && (x.v === '_load' || x.v === 'constructor');
            if (!its && !((x.v === 'constructor' || x.v === '_load') && x.k === 'id' && call) && !(x.v === 'module' && x.k === 'id' && p[i + 1] && p[i + 1].v === '.' && p[i + 2] && p[i + 2].v === 'exports')) out.push({ odd: x.v });
        }
        if (x.k === 'str' && x.v === 'require') out.push({ odd: "'require'" });
        if (x.k === 'id' && x.v.indexOf('\\') >= 0) out.push({ odd: x.v + ', a name in letters by number' });
        // the module's own wrapper, Node's process by a key that is made up, and what reads a thing by its name
        const key = p[i + 1] && p[i + 1].v === '[' && p[i + 1].k === 'p';
        if (x.k === 'id' && x.v === 'arguments' && key) out.push({ odd: 'arguments[...]' });
        if (x.k === 'id' && x.v === 'process' && key && !(p[i + 2] && p[i + 2].k === 'str' && p[i + 3] && p[i + 3].v === ']')) out.push({ odd: 'process[...]' });
        if (x.k === 'id' && /^(Reflect|getOwnPropertyDescriptors?)$/.test(x.v)) out.push({ odd: x.v });
        if (x.k !== 'id' || (x.v !== 'require' && !(helper && x.v === 'load')) || (x.v === 'load' && p[i - 1] && p[i - 1].v === '.')) return;
        const a = p[i + 1], b = p[i + 2], c = p[i + 3];
        out.push({ name: a && a.v === '(' && b && b.k === 'str' && c && c.v === ')' && !(p[i - 1] && p[i - 1].v === '.') ? b.v : null });
    });
    return { list: out, says: p.map((x) => x.v) };
}

/** o: spec (app.json), own { file: text }, shared { file: text } in place of the real ones -> { bad: [], shared: [] } */
function look(o) {
    const bad = [], seen = new Set(), listed = o.spec.shared || [];
    Object.keys(o.spec.signals || {}).forEach((i) => { if (WORDS.test(i) || WORDS.test(JSON.stringify(o.spec.signals[i]))) bad.push('app.json: the signal ' + i); });
    listed.forEach((f) => { if (NEVER.indexOf(f.replace(/\.js$/, '')) >= 0) bad.push('app.json: shared ' + f); });
    const read = (kind, name) => { try { return kind === 'own' ? o.own[name + '.js'] : kind === 'shared' && o.shared && o.shared[name + '.js'] ? o.shared[name + '.js'] : fs.readFileSync(path.join(ROOT, kind === 'kit' ? 'kit/runtime' : 'shared', name + '.js'), 'utf8'); } catch (e) { return undefined; } };
    const visit = (kind, name, by) => {
        const id = kind + '/' + name;
        if (seen.has(id)) return;
        seen.add(id);
        const t = read(kind, name);
        if (t === undefined) { if (kind !== 'kit') bad.push(by + ' asks for ' + name + ', which is not there'); return; }
        // shared/ has one helper, load(name): its calls count as requires, and its own require is then no unknown one
        const code = asks(t);
        if (kind !== 'kit') { const re = kind === 'own' ? WORDS : LINK, m = code.says.map((v) => re.exec(v)).filter((x) => x)[0]; if (m) bad.push(name + '.js: ' + m[0]); }
        if (kind !== 'kit') { const k = code.says.filter((v) => KIN.test(v))[0]; if (k) bad.push(name + '.js: ' + k + ', another program or thread'); }
        for (const x of code.list) {
            if (x.odd) { if (kind !== 'kit') bad.push(name + '.js: ' + x.odd + ', a way round require'); continue; }
            if (x.name === null) { if (kind !== 'kit') bad.push(name + '.js: a require that is not a plain name'); continue; }
            if (kind !== 'kit' && x.name.indexOf('.') !== 0) { if (BUILTIN.indexOf(x.name) < 0) bad.push(name + '.js asks for ' + x.name + ', which is not one of Node\'s that it may use'); continue; }
            const at = name === 'plain_file' && REPO_KIT.test(x.name) ? './kit/' + x.name.replace(REPO_KIT, '') : x.name;
            if (at.indexOf('./') !== 0 || at.indexOf('/../') >= 0) { if (kind !== 'kit') bad.push(name + '.js asks for ' + at + ', which is not beside it'); continue; }
            const r = at.slice(2).replace(/\.js$/, ''), here = kind === 'kit' ? 'kit/' + r : r;
            // the kit's own start (mgu.js) loads what it needs for the page; of the kit the app's and shared/'s own wishes count
            if (kind !== 'kit' && NEVER.indexOf(here) >= 0) bad.push(name + '.js asks for ' + here);
            if (here.indexOf('kit/') === 0) { if (kind !== 'kit') seen.add('kit/' + here.slice(4)); continue; }
            if (o.own[r + '.js'] !== undefined && kind === 'own') { visit('own', r, name); continue; }
            if (listed.indexOf(r + '.js') < 0) bad.push(name + '.js asks for ' + r + ', which app.json does not list');
            visit('shared', r, name);
        }
    };
    visit('own', 'main', 'app.json');
    const used = listed.filter((f) => seen.has('shared/' + f.slice(0, -3)));
    listed.forEach((f) => { if (used.indexOf(f) < 0) bad.push('app.json: shared ' + f + ' is loaded by nobody'); });
    Object.keys(o.own).forEach((f) => { if (!seen.has('own/' + f.slice(0, -3))) bad.push(f + ' is loaded by nobody'); });
    return { bad, shared: used };
}
const real = () => ({ spec: JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8')), own: fs.readdirSync(APP).filter((f) => /\.js$/.test(f)).reduce((o, f) => { o[f] = fs.readFileSync(path.join(APP, f), 'utf8'); return o; }, {}) });

const r = look(real());
if (process.argv.indexOf('--list') >= 0) { console.log(r.shared.sort().join('\n')); process.exit(0); }
let bad = 0;
const say = (ok, what) => { if (!ok) bad++; console.log((ok ? 'ok   ' : 'FAIL ') + what); };
say(!r.bad.length, 'nothing that draws, commands the map or asks a unit; ' + r.shared.length + ' shared files, each listed and used' + (r.bad.length ? ': ' + r.bad.join('; ') : ''));
const no = (what, change) => { const o = real(); change(o); const x = look(o); say(x.bad.length > 0, what + (x.bad.length ? ': refused, ' + x.bad[0] : ': let through')); };
no('the diagnostic link in app.json', (o) => { o.spec.signals['com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu'] = { _methods: ['sendTasuRequest'] }; });
['cluster_render_client', 'woc_ctl', 'hud_claim', 'screen', 'waze', 'hud_extras', 'cam_draw'].forEach((n) => {
    no(n + ' in app.json', (o) => { o.spec.shared.push(n + '.js'); });
    no(n + ' required by main.js', (o) => { o.own['main.js'] += "\nrequire('./" + n + "');\n"; });
    no(n + ' listed and required', (o) => { o.spec.shared.push(n + '.js'); o.own['page.js'] += '\nrequire("./' + n + '");\n'; });
});
['kit/diag', 'kit/readonly-diag', 'kit/hud_claim', 'kit/renderd'].forEach((n) => no(n + ' required', (o) => { o.own['grant.js'] += "\nrequire('./" + n + "');\n"; }));
no('a name put together', (o) => { o.own['main.js'] += "\nrequire('./woc_' + 'ctl');\n"; });
no('a name put together for load()', (o) => { o.own['turn.js'] += "\nfunction load(name) { try { return require(name); } catch (e) { return null; } }\nload('./woc_' + 'ctl');\n"; });
no('a forbidden file by load()', (o) => { o.own['turn.js'] += "\nfunction load(name) { try { return require(name); } catch (e) { return null; } }\nload('./screen');\n"; });
no('require under another name', (o) => { o.own['main.js'] += "\nconst rq = require; rq('./kit/diag');\n"; });
no('hud_claim in two pieces', (o) => { o.own['main.js'] += "\nrequire('./kit/hud' + '_claim');\n"; });
no('a require behind a string with two strokes', (o) => { o.own['main.js'] += "\nconst v = 'x //'; require('./kit/diag');\n"; });
no('a require between two strings that look like a comment', (o) => { o.own['main.js'] += "\nconst v = '/*'; require('./kit/diag'); const z = '*/';\n"; });
no('a require behind a regular expression', (o) => { o.own['main.js'] += "\nconst v = /[/*]/.test('a'); require('./kit/diag'); const z = '*/';\n"; });
no('a name in letters by number', (o) => { o.own['main.js'] += "\nrequire('./kit/di\\x61g');\n"; });
no('module.require', (o) => { o.own['main.js'] += "\nmodule.require('./kit/diag');\n"; });
no('a require by the main module', (o) => { o.own['main.js'] += "\nprocess.mainModule.require('./kit/diag');\n"; });
no('a require out of a text', (o) => { o.own['main.js'] += "\n(0, eval)('req' + 'uire')('./kit/diag');\n"; });
no('module by a key', (o) => { o.own['main.js'] += "\nprocess['main' + 'Module'].require('./kit/diag');\n"; });
no('a name out of a template', (o) => { o.own['main.js'] += "\nconst a = 'diag'; require(`./kit/${a}`);\n"; });
no('the diagnostic link out of a shared file', (o) => { o.shared = { 'atomic.js': fs.readFileSync(path.join(ROOT, 'shared', 'atomic.js'), 'utf8') + "\nconst i = 'com.harman.infotainment.systemfunctions.tasu.tasu.Internal' + 'Tasu';\n" }; });
no('the drawing engine\'s socket', (o) => { o.own['turn.js'] += "\nrequire('net').connect('/dev/shm/cluster-render/render.sock');\n"; });
[["require('child_process').fork(__dirname + '/kit/' + 'diag.js')", 'fork of a file'], ["require('child_process').execFile('/usr/bin/node', [__dirname + '/kit/diag.js'])", 'a program started'], ["require('cluster').setupMaster({ exec: __dirname + '/kit/diag.js' })", 'cluster'],
    ["new (require('worker" + "_threads').Worker)(__dirname + '/kit/diag.js')", 'a thread'], ["require('vm').runInThisContext('1')", 'vm'], ["require('module')", "Node's own loader"], ["require('repl')", 'repl'], ["process.binding('spawn_sync')", 'process.binding'], ["process._linkedBinding('x')", 'process._linkedBinding'],
    ["const c = 'child_' + 'process'; process[c]", 'child_process in two pieces'], ["require('/usr/lib/node_modules/x')", 'a path from the root'], ["require('../kit/runtime/diag')", 'a path upwards'], ["require('./x/../kit/diag')", 'a way round by a folder'], ["require('dgram')", 'a module that it has no use for']].forEach((x) => {
    no(x[1], (o) => { o.own['main.js'] += '\n' + x[0] + ';\n'; });
    no(x[1] + ', in a shared file', (o) => { o.shared = { 'atomic.js': fs.readFileSync(path.join(ROOT, 'shared', 'atomic.js'), 'utf8') + '\n' + x[0] + ';\n' }; });
});
[["const q = `${require('./kit/diag')}`", 'a require in a template'], ["arguments[1]('./kit/diag')", "the module's own wrapper"], ["arguments[1](['child', 'process'].join('_')).fork('x')", 'and a name joined for it'], ['requ\\u0069re(\'./kit/diag\')', 'require with a letter by number'],
    ["if (1) /'/.test('x'); require('./kit/diag'); //'", 'a require behind a regular expression after if (...)'], ["Object.getOwnPropertyDescriptor(Object.getPrototypeOf(() => 1), 'const' + 'ructor').value('return pro' + 'cess')()", 'a text run as code, by a descriptor'], ["const k = 'bind'; process[k + 'ing']('spawn_sync')", 'process by a key put together'], ["Reflect.get(process, 'mainModule')", 'Reflect']].forEach((x) => no(x[1], (o) => { o.own['main.js'] += '\n' + x[0] + ';\n'; }));
no('a shared file that nobody lists', (o) => { o.spec.shared = o.spec.shared.filter((f) => f !== 'atomic.js'); });
console.log(bad ? '\n' + bad + ' failed' : '\nall ok');
process.exit(bad ? 1 : 0);
