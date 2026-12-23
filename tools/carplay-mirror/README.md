# Cat Clusters helper (0.5.0)

Store tool `cat-clusters-mirror` of Cat Clusters («Cat Clusters CarPlay mirror» before 0.5.0): a small root service on the
head unit for two things an app may not do itself. Cat Clusters 0.37 requires it, so the Store installs both.

The app connects to `/run/cat-clusters-mirror/ctl.sock` (its own user's, 0600; until that user is known, 0660 for the
Store's apps, group `tm_oap_app`) and sends one line of JSON; the answer is one line, codes only.

| Request | What it does | `code` |
|---|---|---|
| `{"op":"wifi"}` | Has the Store's Internet uplink (`mgu-uplink`) scan for Wi-Fi now; the uplink then joins a network saved in Store › Wi-Fi by itself | `ok`, `busy`, `soon`, `starting`, `off`, `nouplink`, `noanswer`, `refused` |
| `{"op":"maplog"}` | Puts what Maps on cluster logged since the last kept part into `/run/cat-clusters-mirror/maps.log.gz`, for the app's user alone (0400), for 10 minutes; the answer has its `id` | `ok`, `none`, `soon`, `noapp`, `failed` |
| `{"op":"maplog-done","id"}` | That part is on the server: the file goes, the next one starts after it | |

**Wi-Fi.** The uplink's request socket is root's. The helper sends it exactly one line, `{"op":"wifi-scan"}`, with nothing of
the app's in it: it can't join, save, forget or switch anything, and no network name or password passes through. Its own
limits: not within 150 s of its start or of a wake (a scan while the car starts its Wi-Fi can break wireless CarPlay), 8 s
apart, 120 an hour. When to look is the app's business (`shared/wifi_seek.js`).

**The map's log.** Read only: the render's log (`/var/opt/waze-on-cluster/log/waze-on-cluster.log`, `.1`) and the journal parts
Maps on cluster keeps around a failure (`journal/journal-*.log`: its own and cluster-render's lines; the kernel's only about
memory, the graphics and crashes; other services' only when systemd or its patch says them). Each line is scrubbed: network, phone, device, track and street names, IP and MAC addresses, positions, VINs,
keys, e-mail addresses, links. At most the newest 1.5 MB a part. Links and pipes in place of a log are not followed. It
deletes none of Maps on cluster's files.

At start it removes what the builds before it left. `/run/cat-clusters-mirror/status.json` says that it runs;
`/var/opt/cat-clusters-mirror/maplog.json` how far the map's log was sent. The service never exits by itself: a stopped
service off the head unit's list restarts the head unit.

Checks: `node tools/mirror_helper_check.js` (also under `node:8.16.2`): `probe.js` on temporary folders with an uplink of
the test's.

Its first job (0.1.0 - 0.3.0, checks for a CarPlay mirror; 0.4.0 did nothing) is in the repository's history. Everything here
is our own code (MIT).
