#!/usr/bin/env python3
"""The room a package needs on the unit against its own "maxDiskUsage" (kit/tools/build.py disk_needed, room_on_the_unit).

Faults 0.1.0 was built with 4 MiB and the Store refused it in the car: E_APP_MANAGER_MAX_DISK_USAGE_EXCEEDED.

    python3 tools/pack_room_check.py      # exit 1 on any failure; needs no SDK and no car
"""
import glob
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'kit', 'tools'))
import build  # noqa: E402

MIB = 1 << 20
bad = []


def ok(cond, what):
    print(('ok   ' if cond else 'FAIL ') + what)
    if not cond:
        bad.append(what)


def refused(src, limit):
    try:
        build.room_on_the_unit(src, limit)
        return ''
    except SystemExit as e:
        return str(e)


with tempfile.TemporaryDirectory() as d:
    os.makedirs(os.path.join(d, 'a', 'b'))
    for name, size in (('one.js', 1), ('a/two.js', 4096), ('a/b/three.bin', 2 * MIB + 1)):
        with open(os.path.join(d, name), 'wb') as f:
            f.write(b'x' * size)
    need = build.disk_needed(d)
    # three folders, whole blocks of 4 KiB, 1 MiB of the unit's own, and all of it twice
    ok(need == 2 * (3 * 4096 + 4096 + 4096 + (2 * MIB + 4096) + MIB), 'whole blocks, folders, the unit\'s own share, twice: %d' % need)
    ok('maxDiskUsage' in refused(d, 4 * MIB), 'a package of 2 MiB is not built with a limit of 4 MiB (Faults 0.1.0)')
    ok('maxDiskUsage' in refused(d, need - 1) and refused(d, need) == '', 'the border: one byte less is refused, just enough is not')
    ok(refused(d, 20971520) == '', 'the default limit takes it')

    # the trips' room: what the limit leaves beside the package and the rest, whole MiB, never under app.json's number; it goes into the package's own copies
    room, rest = build.room_for_trips, build.DISK_REST
    ok(room(d, need + rest + 40 * MIB + 5, 32 * MIB) == 40 * MIB and room(d, need + rest + 40 * MIB - 1, 32 * MIB) == 39 * MIB and room(d, need + rest + 3 * MIB, 32 * MIB) == 32 * MIB,
       'the room for trips: what maxDiskUsage leaves, in whole MiB, and never less than before')
    for f in ('javascript/kit/app-spec.json', 'config/base.json'):
        os.makedirs(os.path.dirname(os.path.join(d, f)))
        with open(os.path.join(d, f), 'w') as out:
            json.dump({'config': {'recorder': {'capBytes': 32 * MIB, 'segmentMs': 60000}}}, out, indent=1)
    limit = build.disk_needed(d) + rest + 37 * MIB
    got = build.give_the_trips_room(d, {'config': {'recorder': {'capBytes': 32 * MIB}}}, limit)
    wrote = [json.load(open(os.path.join(d, f)))['config']['recorder']['capBytes'] for f in ('javascript/kit/app-spec.json', 'config/base.json')]
    ok(got == 37 * MIB and wrote == [got, got] and build.disk_needed(d) + rest + got <= limit, 'the build writes it into the package, and all of it together stays under the limit: %s' % wrote)
    ok(build.give_the_trips_room(d, {'config': {}}, limit) is None, 'an app without a recorder has none')

# the ceiling (tools/ceiling_check.js) needs Node: without one the build stops with one line, not with a traceback
path = os.environ.get('PATH', '')
try:
    os.environ['PATH'] = ''
    said = ''
    try:
        build.under_the_ceiling('cat_clusters', ROOT)
    except SystemExit as e:
        said = str(e)
    except Exception as e:                                       # noqa: BLE001
        said = 'a traceback: %r' % e
    ok('no node on the PATH' in said and '\n' not in said, 'no node on the PATH: one plain line (%s)' % said)
finally:
    os.environ['PATH'] = path

# a build that stops leaves no package of its version from an earlier build: it would pass for this one
with tempfile.TemporaryDirectory() as d:
    was, build.DIST = build.DIST, d
    fit, build.fit_to_unit = build.fit_to_unit, lambda *a: sys.exit('stopped here')
    with open(os.path.join(ROOT, 'apps', 'cat_clusters', 'app.json'), encoding='utf-8') as f:
        now = json.load(f)['version']
    names = ['cat_clusters@%s.%s' % (v, k) for v in (now, '0.0.1') for k in ('mgu', 'tgz')] + ['cat_faults@%s.tgz' % now]
    for n in names:
        open(os.path.join(d, n), 'w').close()
    said = ''
    try:
        build.build('cat_clusters')
    except SystemExit as e:
        said = str(e)
    left = [n for n in names if os.path.exists(os.path.join(d, n))]
    ok(said == 'stopped here' and left == names[2:], 'a stopped build leaves no older package of its version, and touches no other (%s)' % ' '.join(left))
    build.DIST, build.fit_to_unit = was, fit

for p in sorted(glob.glob(os.path.join(ROOT, 'apps', '*', 'app.json'))):
    with open(p, encoding='utf-8') as f:
        spec = json.load(f)
    ok(spec.get('maxDiskUsage', 20971520) >= 16 * MIB, '%s: maxDiskUsage is not under 16 MiB' % spec['id'])

print('%d failed' % len(bad))
sys.exit(1 if bad else 0)
