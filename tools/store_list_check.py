#!/usr/bin/env python3
"""What the car's Store is told of each app (mgu-repo.json), against what the app's build really reads.

    python3 tools/store_list_check.py [cat_faults ...]    # every app, or these
    python3 tools/store_list_check.py --since e56287c     # and: whom a push offers to a car that has that commit's apps

The Store offers an installed app of the same number again when something in its folder, its entry's "build.shared" or
the build script has changed. A file missing from that list is worse than one too many: the Store would build without it,
fail, build again from the whole repository and say nothing, and a later change of that file would never be offered.

For each app: one entry lists it; every path of it is there; each file its build opens (Python's audit events, in a
copy of the repository) is inside the list; the package built from the listed paths alone is the same, byte for byte,
as from the whole repository; every './file' its own and shared code asks for is in the package; a file named one by
one is one that the build opens. With --since: an app whose listed files or whose entry changed must have a higher
number. The Store's deploy tool leaves an installed app of the same number as it is ("already installed; nothing to
change") and refuses a lower one. The SDK is a made-up one. Python 3 and git only. Exit 1 on any failure.
"""
import argparse, json, os, re, shutil, subprocess, sys, tarfile, tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
# asked for in a try, and the app has its own answer without it: (the file that asks, the one it asks for)
DOES_WITHOUT = {'cat_faults': {('car_clock.js', './rec_format')},
                # in the package the kit lies in ./kit, asked for first; the other place is the repository's
                'cat_clusters': {('plain_file.js', '../kit/runtime/plain_file'), ('steady.js', '../kit/runtime/steady')},
                'cat_link': {('plain_file.js', '../kit/runtime/plain_file')}}
# run in the copy: the build under Python's audit events, every repository file or folder it opens or lists on stderr
AUDIT = '''
import os, runpy, sys
root, script, seen = os.path.realpath(sys.argv[1]), sys.argv[2], set()
def hook(event, args):
    if event in ('open', 'os.listdir', 'os.scandir') and args and isinstance(args[0], (str, bytes, os.PathLike)):
        p = os.path.realpath(os.fsdecode(args[0]))
        if p.startswith(root + os.sep) and (event == 'open') == os.path.isfile(p):
            seen.add(p[len(root) + 1:])
sys.dont_write_bytecode = True
sys.addaudithook(hook)
sys.argv = [script] + sys.argv[3:]
try:
    runpy.run_path(script, run_name='__main__')
finally:
    for p in sorted(seen):
        print('READ ' + p, file=sys.stderr)
'''
failed = 0


def ok(cond, what):
    global failed
    if not cond:
        failed += 1
        print('FAIL ' + what)
    return cond


def git(*args):
    return subprocess.run(['git', '-C', ROOT] + list(args), stdout=subprocess.PIPE, check=True).stdout.decode()


def show(commit, path):
    """A JSON file as that commit has it; None where it has none."""
    r = subprocess.run(['git', '-C', ROOT, 'show', '%s:%s' % (commit, path)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    return None if r.returncode else json.loads(r.stdout.decode())


def number(version):
    return tuple(int(n) for n in re.findall(r'\d+', version)[:3])


def offered(since, app, version, entry, paths):
    """What the push means for a car that has that commit's app, for the ok line; a push in vain is a failure."""
    old = show(since, entry['path'] + '/app.json')
    if old is None:
        return ', new since %s' % since
    old = old['version']
    if number(version) > number(old):
        return ', %s -> %s: offered' % (old, version)
    if old != version:
        ok(False, '%s: %s is lower than the %s of %s: the car does not install it. Raise its version.' % (app, version, old, since))
        return ''
    moved = [f for f in git('diff', '--name-only', '-z', since, '--', *paths).split('\0') if f]
    moved += [f for f in git('ls-files', '-z', '--others', '--exclude-standard', '--', *paths).split('\0') if f]
    # the Store counts the entry's text too, its order as well
    if json.dumps(entries(show(since, 'mgu-repo.json') or {}, [app]).get(app)) != json.dumps([entry]):
        moved.insert(0, 'its entry in mgu-repo.json')
    ok(not moved, '%s: still %s, but changed since %s: the Store offers it and the car keeps the old one. Raise its version. Changed: %s%s'
       % (app, version, since, ', '.join(moved[:8]), ' and %d more' % (len(moved) - 8) if len(moved) > 8 else ''))
    return ', not touched since %s: not offered' % since


def entries(repo, apps):
    """{app id: [its entries]} as the Store reads mgu-repo.json: "components" first, then the folders of "apps"."""
    out = {a: [] for a in apps}
    for c in repo.get('components', []):
        if c.get('kind') == 'app':
            out.setdefault(c['id'], []).append(c)
    patterns = repo.get('apps', [])
    for p in patterns if isinstance(patterns, list) else [patterns]:
        for a in apps:
            if a not in p.get('exclude', []) and 'apps/' + a not in p.get('exclude', []):
                out[a].append(dict(p, id=a, path='apps/' + a))
    return out


def inside(p, paths):
    return any(p == q or p.startswith(q + '/') for q in paths)


def copy(files, to):
    for f in files:
        os.makedirs(os.path.dirname(os.path.join(to, f)), exist_ok=True)
        shutil.copy(os.path.join(ROOT, f), os.path.join(to, f))
    os.makedirs(os.path.join(to, 'oap-sdk'), exist_ok=True)
    for name, text in (('index.js', 'module.exports = {};\n'), ('package.json', '{"name": "oap-sdk", "version": "0.0.0"}\n')):
        with open(os.path.join(to, 'oap-sdk', name), 'w') as f:
            f.write(text)


def package(at, app, version, build):
    """Builds app in the copy at: ({file: bytes} of the package or None, what it opened, its last words)."""
    args = [a.replace('{id}', app) for a in build['args']]
    r = subprocess.run([sys.executable, '-c', AUDIT, at, os.path.join(at, build['python'])] + args, cwd=at,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    err = r.stderr.decode('utf-8', 'replace').splitlines()
    read = {line[5:] for line in err if line.startswith('READ ')}
    said = [line for line in err if not line.startswith('READ ')]
    out = os.path.join(at, build['output'].replace('{id}', app).replace('{version}', version))
    if r.returncode or not os.path.isfile(out):
        return None, read, said[-1] if said else 'no package'
    with tarfile.open(out) as tar:
        return {m.name: tar.extractfile(m).read() for m in tar if m.isfile()}, read, ''


def unanswered(app, pack):
    """The './file' that the app's own and shared code asks for and the package has not (the kit's own files aside)."""
    out, top = [], 'package/javascript/'
    for name in sorted(pack):
        if not name.startswith(top) or name.startswith(top + 'kit/') or not name.endswith('.js'):
            continue
        for line in pack[name].decode('utf-8').splitlines():
            if re.match(r'\s*(//|/?\*)', line):
                continue
            for want in re.findall(r'''require\(\s*['"](\.[^'"]+)['"]\s*\)''', line):
                p = os.path.normpath(os.path.join(os.path.dirname(name), want))
                if not any(p + e in pack for e in ('', '.js', '.json', '/index.js')) and \
                        (name[len(top):], want) not in DOES_WITHOUT.get(app, ()):
                    out.append('%s asks for %s' % (name[len(top):], want))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--since', help='a commit a car has its apps from (the last push)')
    ap.add_argument('apps', nargs='*')
    args = ap.parse_args()
    since = args.since
    if since is not None and subprocess.run(['git', '-C', ROOT, 'rev-parse', '--verify', '--quiet', '--end-of-options', since + '^{commit}'],
                                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
        print('FAIL --since %s: this repository has no such commit' % since)
        return 1
    with open(os.path.join(ROOT, 'mgu-repo.json'), encoding='utf-8') as f:
        repo = json.load(f)
    # the files as they stand here, committed or not, but none that git ignores
    files = sorted(f for f in set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0'))
                   if f and os.path.isfile(os.path.join(ROOT, f)))
    apps = sorted(f.split('/')[1] for f in files if re.match(r'^apps/[^/]+/app\.json$', f))
    tmp = tempfile.mkdtemp(prefix='store_list_check-')
    try:
        whole = os.path.join(tmp, 'whole')
        copy([f for f in files if inside(f, ['apps', 'shared', 'kit', 'mgu-repo.json'])], whole)
        for app, mine in sorted(entries(repo, apps).items()):
            if args.apps and app not in args.apps:
                continue
            before = failed
            if not ok(len(mine) == 1, '%s: mgu-repo.json lists it %d times (once under "components", then also in the "exclude" of "apps")' % (app, len(mine))):
                continue
            entry, build = mine[0], mine[0]['build']
            paths = [entry['path']] + build['shared'] + [build['python']]
            gone = [p for p in paths if not any(inside(f, [p]) for f in files)]
            ok(not gone, '%s: listed and not in the repository: %s' % (app, ', '.join(gone)))
            with open(os.path.join(ROOT, entry['path'], 'app.json'), encoding='utf-8') as f:
                version = json.load(f)['version']
            full, read, why = package(whole, app, version, build)
            if not ok(full is not None, '%s: does not build from the whole repository: %s' % (app, why)):
                continue
            opened = {p for p in read if os.path.isfile(os.path.join(whole, p)) and not inside(p, ['dist', 'oap-sdk'])}
            missing = sorted(p for p in opened if not inside(p, paths))
            ok(not missing, '%s: the build reads what its list in mgu-repo.json lacks: %s' % (app, ', '.join(missing)))
            part = os.path.join(tmp, app)
            copy([f for f in files if inside(f, paths)], part)
            less, _, why = package(part, app, version, build)
            if ok(less is not None, '%s: does not build from its listed files alone: %s' % (app, why)):
                differ = sorted(n for n in set(full) | set(less) if full.get(n) != less.get(n))
                ok(not differ, '%s: another package from its listed files alone: %s' % (app, ', '.join(differ[:8])))
            lost = unanswered(app, full)
            ok(not lost, '%s: not in its package (app.json "shared"): %s' % (app, ', '.join(lost)))
            idle = [p for p in build['shared'] if os.path.isfile(os.path.join(ROOT, p)) and p not in opened]
            ok(not idle, '%s: listed and never read, each change of it would offer the app for nothing: %s' % (app, ', '.join(idle)))
            offer = offered(since, app, version, entry, paths) if since else ''
            if failed == before:
                print('ok   %s %s: %d files read, all listed; the same package from the list alone%s' % (app, version, len(opened), offer))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
