// A new version of the site takes the old one's files away: a page left open since then asks for a part that is not there any more. It is
// told from a lost connection by the start page: when that one names another script, the site has changed, and one reload puts it right.

/** The script a start page begins with; '' when it is not ours (the login page has none, a proxy's own page another). */
export const scriptOf = (html: string): string => /<script\b[^>]*\bsrc="(\/ui\/assets\/[\w.-]+\.js)"/.exec(html)?.[1] || '';
/** Whether to reload now: `here` is what this window runs, `there` what the server gives, `tried` what it was reloaded for already. */
export const stale = (here: string, there: string, tried: string | null): boolean => !!here && !!there && here !== there && there !== tried;

const KEY = 'cc_fresh';
/** Reloads the page when the site is another one than this window's, once for each version of it. -> whether it does. */
export async function reloadIfStale(): Promise<boolean> {
  try {
    const r = await fetch('/', { headers: { accept: 'text/html' }, cache: 'no-store', credentials: 'same-origin' });
    const there = r.ok ? scriptOf(await r.text()) : '', here = document.querySelector('script[src^="/ui/assets/"]')?.getAttribute('src') || '';
    if (!stale(here, there, sessionStorage.getItem(KEY))) return false;
    sessionStorage.setItem(KEY, there);
    window.location.reload();
    return true;
  } catch { return false; }
}
