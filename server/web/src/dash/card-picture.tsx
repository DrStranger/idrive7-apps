// The picture on a card: the document's own little one at once, then a sharp one drawn here once and kept by the browser (Cache API, not
// localStorage: that one's few megabytes are for drawings the server has not got yet). The key is the drawing and the site's version, so a new
// version of the renderer draws anew.
import { useEffect, useRef, useState } from 'react';
import dash, { type Doc } from 'car:dash';
import { getJson } from '@/lib/api';
import { cn } from '@/lib/utils';
import { picture } from './player';
import type { DashOne } from './api';

const BOX = 'cc-dash-pictures', WIDTH = 640;
const url = (key: string) => '/dash-picture/' + encodeURIComponent(key);
// kept as its data: address, which is what the page's own rules (img-src) let a picture be
async function kept(key: string): Promise<string | null> { try { const r = await (await caches.open(BOX)).match(url(key)); return r ? await r.text() : null; } catch { return null; } }
async function keep(key: string, b: string) {
  try {
    const c = await caches.open(BOX);
    await c.put(url(key), new Response(b));
    const all = await c.keys();
    if (all.length > 60) await Promise.all(all.slice(0, all.length - 60).map((r) => c.delete(r)));
  } catch { /* no cache (plain http, a private window): drawn anew next time */ }
}
/** A short number of a text: enough to tell one drawing from another. */
export function hash(s: string): string { let h = 5381, g = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h = (h * 33) ^ c; g = (g * 33) ^ c; } return (h >>> 0).toString(36) + (g >>> 0).toString(36); }

/** doc: the drawing, or the id of one to be fetched when there is no picture of it yet. */
export function CardPicture({ name, id, doc, thumb, alt, className }: { name: string; id?: string; doc?: Doc; thumb?: string | null; alt: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null), [src, setSrc] = useState(''), [bad, setBad] = useState(false);
  useEffect(() => {
    let on = true;
    const show = (b: string) => { if (on) setSrc(b); };
    const go = async () => {
      const have = await kept(name);
      if (have) return show(have);
      try {
        const d = doc || (await getJson<DashOne>('/ui/api/dash/' + id)).doc;
        const b = await picture({ layout: dash.compile(d).layout }, { width: WIDTH, map: d.elements.some((e) => e.type === 'map' || e.type === 'rim') });
        void keep(name, b);
        show(b);
      } catch { if (on) setBad(true); }      // not ready to be drawn (an error in it), no WebGL: the little one stays
    };
    const o = new IntersectionObserver((l) => { if (l.some((x) => x.isIntersecting)) { o.disconnect(); void go(); } }, { rootMargin: '200px' });
    o.observe(box.current!);
    return () => { on = false; o.disconnect(); };
  }, [name]);
  return (
    <div ref={box} className={cn('dash-pic', className)}>
      {src || thumb ? <img src={src || thumb!} alt={alt} draggable={false} /> : bad ? <span>Картинки пока нет</span> : <span className="dash-pic-wait" />}
    </div>
  );
}
