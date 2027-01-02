import { useCallback, useEffect, useRef, useState } from 'react';

export class HttpError extends Error {
  status: number;
  constructor(status: number) {
    super('HTTP ' + status);
    this.status = status;
  }
}

// a page with work in it (the dashboards' editor) is not left by itself when the session ends: it says so, and he goes when he is ready
let hold: (() => void) | null = null;
export const holdLogin = (fn: (() => void) | null): void => { hold = fn; };

/** The login page with this page as where to come back to (the session ran out, or there was none). */
export function toLogin(now?: boolean): void {
  if (hold && !now) return hold();
  const back = window.location.pathname + window.location.search;
  window.location.assign('/login?next=' + encodeURIComponent(back));
}

// the session's CSRF token, from /ui/api/app (every GET of it refreshes it): sent with every POST as x-csrf-token
let csrf: string | null = null;

/** The token from /ui/api/app, fetched when the page has none yet (or after a refusal: fresh). */
async function token(fresh?: boolean): Promise<string | null> {
  if (!csrf || fresh) await getJson<{ csrf?: string | null }>('/ui/api/app').catch(() => null);
  return csrf;
}

/** For a request that is not a post() below: the archive of «Данные», sent with its progress. */
export const csrfToken = token;

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' }, signal });
  if (r.status === 401) {
    // no session (it ran out, or the owner logged out in another tab): the login page, then back here
    toLogin();
    throw new HttpError(401);
  }
  if (!r.ok) throw new HttpError(r.status);
  const data = (await r.json()) as T;
  if (url.split('?')[0] === '/ui/api/app') {
    const c = (data as { csrf?: unknown }).csrf;
    csrf = typeof c === 'string' && c ? c : null;
  }
  return data;
}

/**
 * A POST with the session's token. A 403 may be a token from before a new login in another tab: the token is fetched
 * again and the POST sent once more. A 401: the login page.
 */
export async function post(path: string, body: URLSearchParams | FormData | string): Promise<Response> {
  const send = (tok: string | null) => {
    // (a string is a JSON, for /ui/api/...)
    const headers: Record<string, string> = body instanceof FormData ? {} : { 'content-type': typeof body === 'string' ? 'application/json' : 'application/x-www-form-urlencoded' };
    if (tok) headers['x-csrf-token'] = tok;
    return fetch(path, { method: 'POST', credentials: 'same-origin', headers, body: body instanceof FormData ? body : body.toString() });
  };
  let r = await send(await token());
  if (r.status === 403) r = await send(await token(true));
  if (r.status === 401) {
    toLogin();
    throw new HttpError(401);
  }
  return r;
}

/**
 * A POST of the page as the old page sends it (a form, or a file as multipart): -> where the answer redirects (the
 * old page's address with ?m=<code>), as a path and its code.
 */
export async function postTo(path: string, body: URLSearchParams | FormData): Promise<{ path: string; m: string | null }> {
  const r = await post(path, body);
  if (!r.ok) throw new HttpError(r.status);
  const u = new URL(r.url);
  return { path: u.pathname, m: u.searchParams.get('m') };
}

/**
 * A button of the page: the very form the old page posts (/cars/approve, /tg/code, ...), checked by the server as
 * before (same origin, the session's token). The answer redirects to the old page with ?m=<code>; that code is all we
 * take from it.
 */
export async function postForm(path: string, fields?: Record<string, string>): Promise<string | null> {
  const r = await post(path, new URLSearchParams(fields || {}));
  if (!r.ok) throw new HttpError(r.status);
  try {
    return new URL(r.url).searchParams.get('m');
  } catch {
    return null;
  }
}

export type Loaded<T> = { data: T | null; error: HttpError | Error | null; loading: boolean; reload: (quiet?: boolean) => void };

/** GET a JSON on mount and whenever the url changes; reload() fetches again (quiet: keep showing the old data). */
export function useData<T>(url: string | null, everyMs?: number): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(!!url);
  const ctrl = useRef<AbortController | null>(null);
  const load = useCallback(
    (quiet?: boolean) => {
      if (!url) return;
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      if (!quiet) setLoading(true);
      getJson<T>(url, c.signal).then(
        (d) => {
          if (c.signal.aborted) return;
          setData(d);
          setError(null);
          setLoading(false);
        },
        (e) => {
          if (c.signal.aborted) return;
          setError(e);
          setLoading(false);
        },
      );
    },
    [url],
  );
  useEffect(() => {
    load();
    return () => ctrl.current?.abort();
  }, [load]);
  useEffect(() => {
    if (!everyMs) return;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') load(true);
    }, everyMs);
    return () => clearInterval(t);
  }, [everyMs, load]);
  return { data, error, loading, reload: load };
}
