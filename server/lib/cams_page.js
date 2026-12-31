'use strict';
/**
 * cams_page.js - the owner's page /cams (in Russian, no script): the builder's state, the countries and their modes,
 * the sources, the car's marks, the owner's own records, the hidden cameras, the packs. Everything that came from a
 * file is escaped; coordinates appear only in a «на карте» link and in the fields of the forms that accept a mark.
 * The owner's camera files (a paid base, server/CAMS.md "File sources"): their date, counts and warnings only, never a
 * row of them.
 */
const S = require('../cams/settings');
const G = require('../cams/geo');
const T = require('./trips');
const SV = require('./svg');
const PG = require('./pages');

const esc = SV.esc;
const { HELP } = require('./help');
const TYPE_RU = { fixed: 'камера', red_light: 'красный свет', average_section: 'участок', mobile_zone: 'мобильная зона', zone: 'зона' };
const MODE_RU = { warn: 'Предупреждать', zone: 'Только зона', off: 'Выключено' };
const KIND_RU = { camera: 'здесь камера', not_here: 'камеры нет', mobile: 'мобильный пост' };
const LEGAL_RU = { allowed: 'разрешено', restricted: 'ограничено', banned: 'запрещено', unclear: 'закон неясен' };
const MSG = {
    saved: 'Сохранено. Сборщик учтёт это при следующем проходе (до минуты).',
    refresh: 'Сборщик соберёт Сербию и соседей при следующем проходе, по очереди, с паузами между запросами.',
    accepted: 'Новое принято: сборщик возьмёт его при следующем проходе.',
    man_added: 'Запись добавлена. В пакетах — после следующего прохода сборщика.',
    man_deleted: 'Запись удалена.',
    mark_accepted: 'Отметка принята.',
    mark_rejected: 'Отметка отклонена.',
    mark_all_rejected: 'Все отметки этой машины отклонены.',
    man_undone: 'Камера по отметке убрана. В пакетах её не будет после следующего прохода сборщика.',
    unhidden: 'Камера возвращена.',
    e_cc: 'Неизвестная страна. Выберите страну из списка.',
    e_cc_pick: 'Место у границы нескольких стран: выберите страну из списка.',
    e_mode: 'Неизвестный режим.',
    e_point: 'Координаты — два числа через запятую, например 44.81234, 20.45678.',
    e_end: 'Для участка нужен конец: координаты через запятую, не совпадающие с началом.',
    e_type: 'Неизвестный тип.',
    e_limit: 'Лимит — целое число от 0 до 300 (пусто — неизвестно).',
    e_dir: 'Направление — градусы от 0 до 359, «оба» или пусто.',
    e_note: 'Заметка — не длиннее 80 знаков.',
    e_id: 'Такой записи нет.',
    e_mark: 'Такой отметки нет или она уже решена.',
    e_near: 'Рядом с отметкой нет камеры из базы: скрывать нечего.',
    e_held: 'Задержанного ответа нет.',
    e_held_old: 'Пока страница была открыта, пришёл другой ответ. Посмотрите новые числа и решите ещё раз.',
    e_far: 'Конец участка дальше 300 км от начала. Проверьте координаты.',
    e_full: 'Слишком много своих записей (5000).',
    e_write: 'Не удалось записать на сервере. То, что было, цело. ' + HELP.rights,
    e_read: 'Сервер сейчас не может прочитать ваши отметки, свои камеры или настройки камер. Они не пропали и не удалены, но здесь их не видно, и изменить ничего нельзя. ' + HELP.rights,
    e_broken: 'Ваши отметки, свои камеры или настройки камер на сервере повреждены, и часть их здесь не видна. Они не удалены: повреждённую копию сервер хранит отдельно, её видно на странице «Данные». ' + HELP.broken,
    e_bad: 'Запрос не понят.'
};
const STALE_MS = 15 * 60000;
const CAR_PACK_MAX = 2097152;      // the car's cap on a pack (shared/cams.js PACK_MAX), the builder's publish cap too
const RULE_NOTE_MS = 3 * 86400000; // «Правило стран обновлено»: shown this long after the pass that took the new rule

function nf(n) {
    if (typeof n !== 'number' || !isFinite(n)) return '—';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
function kb(n) {
    if (!(n >= 0)) return '—';
    return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' КБ' : (n / 1048576).toFixed(1).replace('.', ',') + ' МБ';
}
const mapLink = (lat, lon) => {
    const a = Number(lat).toFixed(6), b = Number(lon).toFixed(6);
    return '<a rel="noreferrer noopener" href="https://www.openstreetmap.org/?mlat=' + a + '&amp;mlon=' + b + '#map=17/' + a + '/' + b + '">на карте</a>';
};
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : null);
const ccName = (cc) => (S.BY_CC[cc] ? S.BY_CC[cc].ru : String(cc || '—'));
const srcName = (id) => (id === 'own' ? 'свои' : S.SRC[id] ? id : String(id));
/** What a source is, in words: its line in the table (which names the country); the bought ones have many countries. */
const titleOf = (id, cc) => (id === 'osm' ? 'OpenStreetMap, ' + ccName(cc) : !S.SRC[id] ? ccName(cc) : S.SRC[id].kind === 'file' ? shortOf(S.SRC[id]) + ', ' + ccName(cc) : S.SRC[id].ru);
const errRu = (code) => (/timeout/.test(code) ? 'источник не ответил вовремя' : /^http_/.test(code) ? 'источник ответил отказом' : code === 'too_big' || code === 'too_dense' ? 'источник прислал слишком много' : code === 'parse' ? 'ответ источника не разобрать' : /^(E|bad_|redirects)/.test(String(code)) ? 'до источника не достучаться' : 'источник не дал данных');
/** Nothing of this file of his can be shown now: that is not the same as none. */
const blind = (d, name) => !!d.trouble && d.trouble.files.indexOf(name + '.json') >= 0;
const dirText = (b, bi) => (bi ? 'оба' : typeof b === 'number' ? b + '°' : '—');
const fileSrcs = () => S.SOURCES.filter((s) => s.kind === 'file');
const shortOf = (s) => String(s.short || s.id);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
/** A file name of a format as the page may show it (POIbase's have spaces; the rest of the check is the builder's). */
const NAME_OK = /^[A-Za-z0-9._ -]{1,64}$/;
/** What a file source's files are (sources.json fmt), for the page's words. */
const fmtOf = (s) => String(s.fmt || 'ASC');

/**
 * «файл от …, в базе N (новых N). Не взяты: вне 56 стран — N, …»: one line per file source with files (counts only).
 * on: the source is ticked in «Источники» (settings.json). The builder lists the folder between its jobs and tries
 * too, so files just copied are read within minutes, also while it collects countries (tail F1 of 18.12.2026); listed
 * is the latest listing's count, so files found are never «файлов нет» (F1b), and a source switched off says so (F2).
 */
function fileText(s, f, mg, day, on) {
    if (!f || typeof f !== 'object') return '';
    const nm = shortOf(s);
    const listed = num(f.listed) || 0;
    // a listing with files the builder has not tried yet: just copied, or a start before the listing settled
    const fresh = listed > 0 && typeof f.seen === 'string' && f.seen !== f.tried && !f.dir_err;
    const found = (n) => 'файлы найдены (' + nf(n) + '), сборщик прочитает их в ближайшие минуты.';
    if (!on) {
        return nm + ': выключен (снята галочка «Вкл.»)' + (num(f.file_at) > 0 ? ', файл от ' + day(f.file_at) : '') + '. Камер ' + nm + ' в пакетах нет.';
    }
    if (f.state === 'off') return nm + ': включён, сборщик возьмёт его файлы в ближайшие минуты.';
    if ((f.dir_err || (f.err && f.state !== 'none')) && !f.done && !(num(f.file_at) > 0) && !fresh) {
        return nm + (!f.dir_err && f.err === 'too_big' && f.stats && f.stats.over ? ': набор не взят' : ': файлы не прочитаны') + ' — см. «Внимание».';
    }
    // no set in use: the files the latest listing found (also before it settled), else none
    if (!(num(f.file_at) > 0) || f.state === 'none' || !(num(f.files) > 0)) {
        const n = listed > 0 && !f.dir_err ? listed : f.state === 'wait' ? num(f.files) || 0 : 0;
        return nm + ': ' + (n > 0 ? found(n) : 'файлов нет. Как положить — README, «Купленная база».');
    }
    const x = f.stats && typeof f.stats === 'object' ? f.stats : {};
    const sp = x.suspect && typeof x.suspect === 'object' ? x.suspect : {};
    const m = mg && typeof mg === 'object' ? mg : {};
    const pts = (num(sp.short) || 0) + (num(sp.long) || 0) + (num(sp.bent) || 0) + (num(sp.border) || 0);
    const cnt = (list) => list.filter((p) => num(p[1]) > 0).map((p) => p[0] + ' — ' + nf(p[1]));
    // the kinds of point the format leaves out (POIbase: files/poibase.js stats.left), then the dropped ones: outside every
    // bbox, on other land away from the candidates' lines, or out at sea (country.js)
    const left = x.left && typeof x.left === 'object' ? x.left : {};
    const other = ['section_end', 'distance', 'dummy', 'access', 'truck', 'semi'].reduce((a, k) => a + (num(left[k]) || 0), 0);
    const gone = cnt([['мобильные посты', left.mobile], ['концы участков, дистанция, въезд, грузовые, муляжи и прочие', other], ['вне 56 стран', x.outside]]);
    const parts = (gone.length ? ['не взяты: ' + gone.join(', ')] : []).concat(cnt([['участков стало точками', pts], ['на платных участках Сербии', m.toll], [fmtOf(s) === 'KML' ? 'плохих точек' : 'плохих строк', x.bad]]));
    const tail = parts.length ? ' ' + parts.join('; ').replace(/^./, (c) => c.toUpperCase()) + '.' : '';
    return nm + ': файл от ' + (num(f.file_at) > 0 ? day(f.file_at) : '—') + ', в базе ' + nf(num(m.total) || 0) + ' (совпали ' + nf(num(m.merged) || 0) + ', новых ' +
        nf(num(m.added) || 0) + ').' + tail + (fresh ? ' Новые ' + found(listed) : '') + ' Частная лицензия, только для этой машины.';
}

/** The same as a paragraph of the old page. */
function fileLine(s, f, mg, day, on) {
    const t = fileText(s, f, mg, day, on);
    return t ? '<p class="muted">' + esc(t) + '</p>' : '';
}

/**
 * The page's words, as plain text, for both pages: the old one (render below escapes and wraps them) and the new one
 * (lib/ui_web.js sends them as they are). -> { message, lines, attention: [{ text, held? }], files, dups, footer, ... }
 */
function model(d, m) {
    const esc = (x) => String(x);     // the texts here are plain; whoever shows them escapes them

    const clock = T.tzClock(d.tz || 'UTC');
    const p2 = (n) => String(n).padStart(2, '0');
    const when = (ms) => { if (!(typeof ms === 'number' && ms > 0)) return '—'; const p = clock.parts(ms); return p2(p.d) + '.' + p2(p.mo) + ' ' + p2(p.h) + ':' + p2(p.mi); };
    const day = (ms) => { const p = clock.parts(ms); return p2(p.d) + '.' + p2(p.mo) + '.' + p.y; };
    const age = (ms) => {
        if (!(typeof ms === 'number' && ms > 0)) return '—';
        const h = (d.now - ms) / 3600000;
        if (h < -0.1) return '—';       // a time still to come (the server's clock ran ahead): no age
        return h < 1 ? 'меньше часа' : h < 48 ? Math.floor(h) + ' ч' : Math.floor(h / 24) + ' дн.';
    };
    const st = d.status && typeof d.status === 'object' ? d.status : null;
    const sum = d.summary && typeof d.summary === 'object' ? d.summary : {};
    const sc = sum.countries && typeof sum.countries === 'object' ? sum.countries : {};
    const jobs = st && st.jobs && typeof st.jobs === 'object' ? st.jobs : {};
    const lines = [];
    const message = Object.prototype.hasOwnProperty.call(MSG, m) ? { code: m, tone: /^e_/.test(m) ? 'warn' : 'muted', text: MSG[m] } : null;

    // the state line
    const sets = d.current ? d.current.sets : {};
    const main = sets.balkans || sets.rs || sets[Object.keys(sets).sort()[0]];
    if (!d.on) lines.push({ tone: 'warn', text: 'Камеры выключены в настройках сервера. Как включить: README, раздел «Камеры».' });
    else if (!st || !(num(st.at) > 0)) lines.push({ tone: 'warn', text: 'Сборщик камер ещё не отвечал. После первого запуска подождите минуту. ' + HELP.silent });
    else if (d.now - st.at > STALE_MS) lines.push({ tone: 'warn', text: 'Сборщик камер не отвечает с ' + when(st.at) + '. Камеры в машине работают по прежней базе. ' + HELP.silent });
    else {
        const built = main ? Date.parse(main.built) : NaN;
        lines.push({ tone: '', text: (isFinite(built) ? 'База обновлена ' + when(built) : 'Пакетов ещё нет: сборщик собирает базу') +
            (main ? ' · пакет ' + main.set + ' №' + main.serial + ', ' + nf(main.count) + ' ' + PG.plural(main.count, 'камера', 'камеры', 'камер') + ', ' + kb(main.bytes) : '') });
    }
    // the job running now (the builder's pulse goes on during it: a long Overpass job is not a builder that stopped)
    const job = st && st.job && typeof st.job === 'object' && typeof st.job.key === 'string' ? st.job : null;
    if (d.on && job && num(st.at) > 0 && d.now - st.at <= STALE_MS) {
        const jk = /^([a-z_]{2,12}):([A-Z]{2})$/.exec(job.key);
        if (jk) {
            lines.push({ tone: 'muted', text: 'Сейчас: ' + (jk[1] === 'osm' ? 'OSM' : jk[1]) + ', ' + ccName(jk[2]) + (num(job.try) > 1 ? ', попытка ' + nf(job.try) : '') +
                (num(job.since) > 0 ? ', с ' + when(job.since) : '') + '.' });
        }
    }
    if (d.dirErr || (st && st.errors_dir)) lines.push({ tone: 'warn', text: 'Сервер не может писать в папку камер. Прежняя база цела. ' + HELP.rights });
    // the country rule of the camera files changed (status.json country_rule): one line for a few days, nothing to press
    const cr = st && st.country_rule && typeof st.country_rule === 'object' ? st.country_rule : null;
    if (cr && num(cr.at) > 0 && d.now - cr.at < RULE_NOTE_MS) {
        const mv = (Array.isArray(cr.moved) ? cr.moved : []).filter((cc) => S.BY_CC[cc]);
        const named = mv.slice(0, 8).map(ccName).join(', ') + (mv.length > 8 ? ' и ещё ' + nf(mv.length - 8) : '');
        const kept = (Array.isArray(cr.kept) ? cr.kept : []).filter((cc) => S.BY_CC[cc]);
        // the file sources the server has read (POIbase's line is not the business of an owner without it)
        const read = fileSrcs().filter((s) => st.files && st.files[s.id] && st.files[s.id].done);
        lines.push({ tone: 'muted', text: 'Правило стран обновлено: страну камер из файлов (' + (read.length ? read : fileSrcs()).map(shortOf).join(', ') + ') теперь определяют границы стран, а не ближайшая камера OSM (' +
            when(cr.at) + ').' + (mv.length ? ' Пересчитаны без «Принять новое»: ' + named + '.' : '') + (num(cr.dropped) > 0 ? ' Задержанное по старому правилу снято.' : '') +
            (kept.length ? ' Задержанное осталось: ' + kept.slice(0, 8).map(ccName).join(', ') + (kept.length > 8 ? ' и ещё ' + nf(kept.length - 8) : '') + ' — в файлах нет большей части прежних камер.' : '') +
            (cr.guarded === 'new_set' ? ' Набор файлов новый — взят с обычными проверками: уменьшения ждут «Принять новое».' :
                cr.guarded === 'short' ? ' В наборе намного меньше камер, чем в базе, — взят с обычными проверками: уменьшения ждут «Принять новое».' : '') });
    }

    // 1. attention
    const att = [];
    const be = st && st.build_err && typeof st.build_err === 'object' ? st.build_err : null;
    if (be) att.push({ text: 'Собрать базу камер не вышло (' + (be.code === 'ENOSPC' ? 'на диске нет места' : esc(String(be.code || 'error').slice(0, 30))) + ', ' + when(num(be.at)) + '). Работает прежняя, сборщик попробует ещё раз сам.' });
    const pb = st && st.pack_bad && typeof st.pack_bad === 'object' ? st.pack_bad : {};
    const pbn = Object.keys(pb).reduce((n, k) => Math.max(n, num(pb[k]) || 0), 0);
    if (pbn > 0) att.push({ text: 'В пакеты не вошли записи, которые машина не смогла бы прочитать: ' + nf(pbn) + '. Чаще всего это участок с опечаткой в координатах конца: проверьте свои записи.' });
    Object.keys(jobs).sort().forEach((k) => {
        const j = jobs[k];
        if (!j || typeof j !== 'object') return;
        const src = String(j.source || ''), cc = String(j.cc || '');
        if (j.held && typeof j.held === 'object' && S.HELD_RE.test(String(j.held.id)) && S.SRC[src] && S.CC_RE.test(cc)) {
            att.push({ text: esc(titleOf(src, cc)) + ': было ' + nf(j.held.prev) + ', пришло ' + nf(j.held.count) + (HELD_RU[j.held.why] || '') + ' — новое не принято.', held: { source: src, cc, held: String(j.held.id) } });
        }
        if (num(j.fails) >= 3) att.push({ text: esc(titleOf(src, cc)) + ': ' + esc(errRu(j.err)) + ', ' + nf(j.fails) + ' ' + PG.plural(j.fails, 'раз', 'раза', 'раз') + ' подряд. Работает прежняя база, сборщик пробует сам.' });
        if (num(j.unfinished) >= 2 && !(job && job.key === k)) {
            att.push({ text: esc(titleOf(src, cc)) + ': сборщик прерывался на этом задании ' + nf(j.unfinished) + ' ' + PG.plural(j.unfinished, 'раз', 'раза', 'раз') +
                ' подряд (не хватило памяти или перезапуск). Следующая попытка — в обычный срок. ' + HELP.journal });
        }
    });
    const ch = st && st.country_held && typeof st.country_held === 'object' ? st.country_held : {};
    Object.keys(ch).sort().forEach((cc) => {
        const h = ch[cc];
        if (!S.BY_CC[cc] || !h || !S.HELD_RE.test(String(h.id))) return;
        att.push({ text: esc(ccName(cc)) + ' целиком: было ' + nf(h.prev) + ', после сборки ' + nf(h.count) + ' — база страны не обновлена.', held: { source: 'osm', cc, held: String(h.id) } });
    });
    (st && Array.isArray(st.warnings) ? st.warnings : []).slice(0, 20).forEach((w) => {
        // the builder keeps a source's warnings while it is off (they are true again once it is back on)
        if (w && typeof w.source === 'string' && d.eff.sources[w.source] === false) return;
        // the same of Serbia's toll sections while Serbia is in no pack
        if (w && w.source === 'rs_toll' && d.eff.countries.RS.mode === 'off') return;
        if (w && w.code === 'plaza_missing') att.push({ text: 'Участки по пунктам оплаты, ' + esc(String(w.corridor || '')) + ': в OSM не нашлось пунктов: ' + nf(w.n) + '. Их участки пропущены.' });
    });
    // the owner's camera files: their age (a yearly licence), errors
    const stFiles = st && st.files && typeof st.files === 'object' ? st.files : {};
    fileSrcs().forEach((s) => {
        const f = stFiles[s.id];
        if (!f || typeof f !== 'object') return;
        const nm = esc(shortOf(s));
        const days = num(f.file_at) > 0 ? Math.floor((d.now - f.file_at) / 86400000) : 0;
        if (f.state === 'expired') att.push({ text: '' + nm + ': файлу больше года — лицензия годовая, камеры ' + nm + ' выключены. Положите свежий файл (README, «Купленная база»).' });
        else if (f.state === 'old') {
            att.push({ text: '' + nm + ': файлу ' + nf(days) + ' ' + PG.plural(days, 'день', 'дня', 'дней') + '. Скачайте свежий' + (hostOf(s.link) ? ' на ' + esc(hostOf(s.link)) : '') +
                ' и положите на сервер (README, «Купленная база»).' });
        }
        const prev = f.used === true ? 'работает прежняя база' : 'камеры ' + nm + ' не используются';
        const x = f.stats && typeof f.stats === 'object' ? f.stats : {};
        const ov = x.over && typeof x.over === 'object' ? x.over : null;
        if (f.dir_err === 'unsafe_dir') att.push({ text: '' + nm + ': на месте папки с вашими файлами лежит что-то другое, файлы не читаются. Как исправить: README, «Купленная база».' });
        if (f.dir_err === 'unreadable') {
            att.push({ text: '' + nm + ': сборщику не хватает прав на чтение ваших файлов: набор не взят, ' + prev + '. Как исправить: README, «Купленная база», шаг 3.' });
        }
        // the files are gone: what was wrong with them is no news (the line under «Источники» says «файлов нет»)
        if (f.state === 'none') return;
        // a source that only adds (POIbase) stands back when it and SCDB are over the budget together (main.js crowded), or
        // its new set is refused beside SCDB's (stats.over.others); a set over the budget by itself says so
        const cw = f.crowd && typeof f.crowd === 'object' && num(f.crowd.max) > 0 ? f.crowd : null;
        const beside = !!ov && num(ov.others) > 0;
        const over = (o, both) => '' + nm + ': ' + (both ? 'вместе с другими купленными файлами камер больше' : 'в наборе больше камер') + ', чем выдержит сборщик (' +
            (o.cc && S.BY_CC[o.cc] ? esc(ccName(o.cc)) + ' — ' + nf(o.cc_rows) + ' при пределе ' + nf(o.cc_max) : nf(o.rows) + ' при пределе ' + nf(o.max)) + '): ';
        if (cw) att.push({ text: over(cw, true) + 'камеры ' + nm + ' не используются, остальные работают.' });
        if (f.err === 'too_big' && ov && num(ov.max) > 0) {
            if (!cw || !beside) att.push({ text: over(ov, beside) + 'набор не взят, ' + prev + '.' });
        } else if (f.err === 'too_big') att.push({ text: '' + nm + ': файлы не прочитаны (слишком большие): ' + prev + '.' });
        else if (f.err === 'unreadable') att.push({ text: '' + nm + ': файлы не прочитаны (нет прав на чтение): ' + prev + '. Как исправить: README, «Купленная база», шаг 3.' });
        else if (f.err === 'not_asc') att.push({ text: '' + nm + ': ни один файл не похож на ' + esc(fmtOf(s)) + ': набор не взят, ' + prev + '.' });
        else if (f.err === 'cut') att.push({ text: '' + nm + ': файл ' + (NAME_OK.test(String(x.cut)) ? esc(x.cut) + ' ' : '') + 'обрезан (недокачан или недокопирован): набор не взят, ' + prev + '. Скопируйте файлы заново (README, «Купленная база»).' });
        else if (f.err === 'crashed') {
            att.push({ text: '' + nm + ': сборщик прервался, читая этот набор (не хватило памяти?): камеры ' + nm + ' не используются. Новый набор файлов сборщик возьмёт сам, ' +
                'а как попробовать этот ещё раз: README, «Купленная база».' });
        } else if (f.err === 'write') {
            att.push({ text: '' + nm + ': набор взят не весь — не удалось записать (кончилось место на диске или нет прав). Ещё попытка — через сутки или с новыми файлами. ' +
                'Быстрее: README, «Купленная база».' });
        } else if (f.err === 'borders') {
            att.push({ text: '' + nm + ': на сервере повреждён или не найден файл границ стран: набор не взят, ' + prev + '. Обновите сервер заново (README, «Обновление»).' });
        } else if (typeof f.err === 'string' && f.err) att.push({ text: '' + nm + ': файлы не прочитаны (' + esc(f.err) + '): ' + prev + '.' });
        (Array.isArray(x.not_asc) ? x.not_asc : []).slice(0, 5).forEach((n) => { if (NAME_OK.test(String(n))) att.push({ text: '' + nm + ': файл ' + esc(n) + ' не похож на ' + esc(fmtOf(s)) + ' — пропущен.' }); });
        (Array.isArray(x.too_big) ? x.too_big : []).slice(0, 5).forEach((n) => { if (NAME_OK.test(String(n))) att.push({ text: '' + nm + ': файл ' + esc(n) + ' слишком большой — пропущен.' }); });
    });
    // a set the builder refused (over the car's 2 MiB): the old pack stays; europe first, the one the car loads
    const over = st && st.pack_over && typeof st.pack_over === 'object' ? st.pack_over : {};
    const kib = (n) => (num(n) > 0 ? nf(Math.ceil(n / 1024)) + ' КБ' : '—');
    const cams = (n) => nf(num(n)) + ' ' + PG.plural(num(n) || 0, 'камера', 'камеры', 'камер');
    Object.keys(over).filter((x) => S.SET_RE.test(x) && over[x] && typeof over[x] === 'object').sort((a, b) => (a === 'europe' ? -1 : b === 'europe' ? 1 : a < b ? -1 : 1)).slice(0, 5).forEach((set) => {
        const o = over[set], old = sets[set] && typeof sets[set] === 'object' ? sets[set] : null;
        const what = 'новый — ' + kib(o.bytes) + ', ' + cams(o.count);
        if (set !== 'europe') {
            att.push({ text: 'Пакет ' + esc(set) + (old ? ' не обновлён' : ' не собран') + ': ' + what + ', больше предела (' + kib(CAR_PACK_MAX) + ')' + (old ? '; остаётся прежний.' : '.') + '' });
            return;
        }
        const bk = sets.balkans && typeof sets.balkans === 'object' ? sets.balkans : null;
        const car = old ? 'Машина получает прежний пакет №' + esc(old.serial) + ' (' + cams(old.count) + ') — без новых камер.' :
            bk ? 'Машина берёт пакет balkans (' + cams(bk.count) + ').' : 'Машине нечего загрузить.';
        att.push({ text: 'Пакет europe ' + (old ? 'не обновлён' : 'не собран') + ': ' + what + ', больше предела машины (' + kib(CAR_PACK_MAX) + '). ' + car + ' Выключите дальние страны в «Страны».' });
    });
    if (st && st.big && typeof st.big === 'object') {
        att.push({ text: 'Пакет europe: ' + kb(num(st.big.bytes)) + ', ' + nf(num(st.big.count)) + ' ' + PG.plural(num(st.big.count) || 0, 'камера', 'камеры', 'камер') +
            ' — близко к пределу машины (2 МБ). Если вырастет ещё — выключите дальние страны в «Страны».' });
    }

    // the source files' lines, the self-check, the footer
    const eff = d.eff;
    const mg = sum.merge && typeof sum.merge === 'object' ? sum.merge : {};
    const files = fileSrcs().map((s) => fileText(s, stFiles[s.id], mg[s.id], day, !!eff.sources[s.id])).filter(Boolean);
    const names = Object.keys(sets).sort((a, c) => (a.length - c.length) || (a < c ? -1 : 1));
    const dupsAll = sum.dups && typeof sum.dups === 'object' ? sum.dups : null;
    const dx = dupsAll && (dupsAll.europe || dupsAll[names[names.length - 1]]);
    const dups = dx && typeof dx === 'object' ? {
        tone: num(dx.left) > 0 ? 'warn' : 'muted',
        text: 'Одна камера дважды (ближе 15 м, через границу — 30 м): при сборке europe сведено ' + nf(num(dx.removed) || 0) +
            (num(dx.xborder) > 0 ? ' (через границу — ' + nf(dx.xborder) + ')' : '') + ', осталось ' + nf(num(dx.left) || 0) + '.'
    } : null;
    // a paid base named only while it is in use
    const paidOn = fileSrcs().filter((s) => stFiles[s.id] && stFiles[s.id].used === true && eff.sources[s.id]);
    const footer = ['Данные: © участники OpenStreetMap (ODbL)' + (paidOn.length ? ', открытые государственные наборы и купленная база ' + paidOn.map((s) => shortOf(s)).join(', ') + ' (частная лицензия)' : ' и открытые государственные наборы') +
        ', см. список источников. База только для вашей машины: не публикуйте её и не выкладывайте пакеты.', 'Предупреждения по базе мест — не радар-детектор; режимы стран — не юридическая консультация.'];
    return { message, lines, attention: att, files, dups, footer, names, ctx: { when, day, age, st, sum, sc, sets, stFiles, eff, mg } };
}

/** Why an answer with enough cameras is held (cams/main.js take). */
const HELD_RU = { moved: ', но почти все камеры на других местах', many: ', во много раз больше', slow: '; за последние недели их становилось всё меньше' };

/** The mark a form is about: its id and its car (an id is unique for its car only). */
const markIn = (x) => (x.car ? '<input type="hidden" name="car" value="' + esc(x.car) + '">' : '') + '<input type="hidden" name="id" value="' + esc(x.id) + '">';
/** The cars with two marks waiting or more: [{ car, n }], for «Отклонить все». */
function markCars(pending) {
    const n = new Map();
    pending.forEach((x) => n.set(x.car, (n.get(x.car) || 0) + 1));
    return Array.from(n.keys()).sort().filter((car) => n.get(car) > 1).map((car) => ({ car, n: n.get(car) }));
}
/** The cameras he added by accepting a mark («здесь камера», «мобильный пост»), the newest first. */
const markRecs = (d) => d.marks.marks.filter((x) => x.state === 'accepted' && x.rec && x.kind !== 'not_here').sort((a, b) => (b.decided || 0) - (a.decided || 0));

/** What the builder saw at a mark (out/marks_view.json), or null. */
const seenOf = (d, x) => { const v = d.view[S.markKey(x)]; return v && typeof v === 'object' ? v : null; };

/** «Принять новое»: the form of a held answer. */
function heldForm(h) {
    return '<form method="post" action="/cams/accept_held"><input type="hidden" name="source" value="' + esc(h.source) + '"><input type="hidden" name="cc" value="' + esc(h.cc) + '">' +
        '<input type="hidden" name="held" value="' + esc(h.held) + '"><button>Принять новое</button></form>';
}

function render(d, m) {
    const md = model(d, m);
    const { when, day, age, sum, sc, sets, stFiles, eff } = md.ctx;
    let b = '<h1>Камеры</h1>';
    if (md.message) b += '<p class="' + md.message.tone + '">' + esc(md.message.text) + '</p>';
    md.lines.forEach((l) => { b += (l.tone ? '<p class="' + l.tone + '">' : '<p>') + esc(l.text) + '</p>'; });
    // 1. attention
    if (md.attention.length) b += '<h2 id="accepted">Внимание</h2><ul>' + md.attention.map((x) => '<li>' + esc(x.text) + (x.held ? ' ' + heldForm(x.held) : '') + '</li>').join('') + '</ul>';

    // 2. countries
    const shown = S.COUNTRIES;      // all 56, with data or not (the form takes up to 60): Slovakia and Cyprus are switched on here
    b += '<h2 id="saved">Страны</h2><form method="post" action="/cams/modes"><input type="hidden" name="cs" value="' + shown.map((c) => c.cc).join(',') + '"><div class="wrap"><table>' +
        '<tr><th>Страна</th><th>Режим</th><th>Мобильные</th><th>Собирать</th><th>Всего</th><th>Фикс.</th><th>Красный</th><th>Участки</th><th>Моб.</th><th>Зоны</th><th>Источники</th><th>Свежесть</th><th>Закон</th></tr>';
    shown.forEach((c) => {
        const e = eff.countries[c.cc];
        const x = sc[c.cc] && typeof sc[c.cc] === 'object' ? sc[c.cc] : {};
        const t = x.types && typeof x.types === 'object' ? x.types : {};
        const srcs = x.sources && typeof x.sources === 'object' ? Object.keys(x.sources).sort().map((s) => esc(srcName(s)) + ' ' + nf(x.sources[s])).join(', ') : '';
        b += '<tr><td>' + esc(c.ru) + '</td><td><select name="m_' + c.cc + '">' + S.MODES.map((mo) => '<option value="' + mo + '"' + (e.mode === mo ? ' selected' : '') + '>' + MODE_RU[mo] + '</option>').join('') + '</select></td>' +
            '<td><input type="checkbox" name="b_' + c.cc + '" value="1"' + (e.mobile ? ' checked' : '') + '></td>' +
            '<td><input type="checkbox" name="f_' + c.cc + '" value="1"' + (e.fetch ? ' checked' : '') + '></td>' +
            '<td>' + nf(num(x.total) || 0) + (num(x.hidden) ? ' <span class="muted">(скрыто ' + nf(x.hidden) + ')</span>' : '') + '</td><td>' + nf(num(t.fixed) || 0) + '</td><td>' + nf(num(t.red_light) || 0) + '</td><td>' + nf(num(t.average_section) || 0) +
            '</td><td>' + nf(num(t.mobile_zone) || 0) + '</td><td>' + nf(num(t.zone) || 0) + '</td><td>' + (srcs || '—') + '</td><td>' + esc(age(num(x.fresh))) + '</td>' +
            '<td class="muted" style="white-space:normal;min-width:16em">' + (c.legal === 'unclear' ? '<b>закон неясен</b> ' + esc(c.note_ru.replace(/^Неясно[.,:]?\s*/, '')) : esc(c.note_ru)) + '</td></tr>';
    });
    b += '</table></div><p><button>Сохранить</button> <span class="muted">«Только зона» — в машине нет точных мест, только участки дороги вокруг них. «Выключено» — данных страны в машине нет вовсе.</span></p></form>';

    // 3. sources
    const ss = sum.sources && typeof sum.sources === 'object' ? sum.sources : {};
    const mg = sum.merge && typeof sum.merge === 'object' ? sum.merge : {};
    b += '<h2 id="refresh">Источники</h2><form method="post" action="/cams/sources"><input type="hidden" name="ss" value="' + S.SOURCES.map((s) => s.id).join(',') + '"><div class="wrap"><table>' +
        '<tr><th>Источник</th><th>Что это</th><th>Лицензия</th><th>Последний приход</th><th>Записей</th><th>Совпали</th><th>Новых</th><th>Вкл.</th></tr>';
    S.SOURCES.forEach((s) => {
        const x = ss[s.id] && typeof ss[s.id] === 'object' ? ss[s.id] : {};
        const m = mg[s.id] && typeof mg[s.id] === 'object' ? mg[s.id] : {};
        b += '<tr><td>' + esc(s.id) + '</td><td>' + esc(s.ru) + '</td><td><a rel="noreferrer noopener" href="' + esc(s.link) + '">' + esc(s.lic_ru || s.attribution) + '</a></td><td>' +
            esc(s.kind === 'file' ? (num(x.last_ok) > 0 ? day(x.last_ok) : '—') : when(num(x.last_ok))) + '</td><td>' + nf(num(x.count) || 0) + '</td><td>' + nf(num(m.merged) || 0) + '</td><td>' + nf(num(m.added) || 0) +
            '</td><td><input type="checkbox" name="s_' + s.id + '" value="1"' + (eff.sources[s.id] ? ' checked' : '') + '></td></tr>';
    });
    b += '</table></div>';
    fileSrcs().forEach((s) => { b += fileLine(s, stFiles[s.id], mg[s.id], day, !!eff.sources[s.id]); });
    b += '<p class="muted">«Совпали» — записи источника, которые слились с камерой другого источника; «Новых» — камеры, которые есть только у него.</p>';
    b += '<p><button>Сохранить</button></p></form><form method="post" action="/cams/refresh"><button>Обновить сейчас</button></form> <span class="muted">Внеочередной сбор Сербии и соседей.</span>';

    // 4. the car's marks
    const pending = d.marks.marks.filter((x) => x.state === 'pending').sort((a, b2) => b2.t - a.t);
    b += '<h2 id="mark">Отметки из машины</h2>';
    if (!pending.length) b += '<p class="muted">' + (blind(d, 'marks') ? 'Отметки сейчас не прочитать, они не пропали.' : 'Отметок нет. Машина пришлёт их, когда водитель нажмёт кнопку.') + '</p>';
    else {
        b += '<div class="wrap"><table><tr><th>Когда</th><th>Машина</th><th>Что</th><th>Скорость</th><th>Ближайшая камера</th><th></th><th>Решение</th></tr>';
        pending.slice(0, 200).forEach((x) => {
            const v = seenOf(d, x);
            const near = v && v.near && typeof v.near === 'object' ? v.near : null;
            const nearText = near ? esc(TYPE_RU[near.type] || String(near.type)) + (num(near.lim) ? ' ' + nf(near.lim) + ' км/ч' : '') + ', ' + nf(near.d) + ' м' : (v ? 'нет в 300 м' : 'сборщик ещё не смотрел');
            let form = '';
            if (x.kind === 'not_here') {
                form = near ? '<form method="post" action="/cams/mark_accept">' + markIn(x) + '<button>Принять: скрыть камеру</button></form>' : '';
            } else {
                // the driver presses after passing: the point goes back along the course by 2 s at the speed
                const back = typeof x.hdg === 'number' && x.kmh > 0 ? G.dest(x.lat, x.lon, (x.hdg + 180) % 360, x.kmh / 3.6 * 2) : [x.lat, x.lon];
                const type = x.kind === 'mobile' ? 'mobile_zone' : 'fixed';
                const kinds = x.kind === 'mobile' ? ['mobile_zone', 'zone'] : ['fixed', 'red_light', 'mobile_zone', 'zone'];
                form = '<form method="post" action="/cams/mark_accept">' + markIn(x) +
                    '<select name="t">' + kinds.map((k) => '<option value="' + k + '"' + (k === type ? ' selected' : '') + '>' + TYPE_RU[k] + '</option>').join('') + '</select> ' +
                    '<input name="p" size="22" value="' + back[0].toFixed(6) + ', ' + back[1].toFixed(6) + '"> лимит <input name="v" size="3" value="' + (near && num(near.lim) ? esc(near.lim) : '') + '">' +
                    ' курс <input name="d" size="4" value="' + (typeof x.hdg === 'number' ? x.hdg : '') + '"> страна <input name="c" size="2" value="' + (v && S.CC_RE.test(String(v.cc)) ? v.cc : '') +
                    '"> <button>Принять</button></form>';
            }
            b += '<tr><td>' + esc(when(x.t)) + '</td><td>' + esc(x.car) + '</td><td>' + esc(KIND_RU[x.kind]) + '</td><td>' + nf(x.kmh) + ' км/ч</td><td>' + nearText + '</td><td>' + mapLink(x.lat, x.lon) + '</td><td>' + form +
                ' <form method="post" action="/cams/mark_reject">' + markIn(x) + '<button>Отклонить</button></form></td></tr>';
        });
        b += '</table></div>';
        if (pending.length > 200) b += '<p class="muted">Показаны 200 последних из ' + nf(pending.length) + '.</p>';
        markCars(pending).forEach((c) => {
            b += '<details><summary>Отклонить все от ' + esc(c.car) + ' (' + nf(c.n) + ')</summary><p>Отклонить ' + nf(c.n) + ' ' + PG.plural(c.n, 'отметку', 'отметки', 'отметок') + ' машины ' + esc(c.car) + '? Вернуть их к решению будет нельзя.</p>' +
                '<form method="post" action="/cams/marks_reject"><input type="hidden" name="car" value="' + esc(c.car) + '"><button>Да, отклонить ' + nf(c.n) + '</button></form></details>';
        });
    }

    // 5. own records
    b += '<h2 id="man">Свои записи</h2>';
    const items = d.manual.items;
    if (items.length) {
        b += '<div class="wrap"><table><tr><th>Тип</th><th>Лимит</th><th>Направление</th><th>Страна</th><th>Заметка</th><th></th><th></th></tr>';
        items.slice(0, 500).forEach((x) => {
            b += '<tr><td>' + esc(TYPE_RU[x.type]) + (x.unofficial ? ' <span class="muted">(неофиц.)</span>' : '') + '</td><td>' + (x.maxspeed ? nf(x.maxspeed) + ' км/ч' : '—') + '</td><td>' + esc(dirText(x.bearing, x.bidir)) +
                '</td><td>' + esc(ccName(x.cc)) + '</td><td>' + esc(x.note) + '</td><td>' + mapLink(x.lat, x.lon) + '</td><td><form method="post" action="/cams/manual_del"><input type="hidden" name="id" value="' + esc(x.id) +
                '"><button>Удалить</button></form></td></tr>';
        });
        b += '</table></div>';
    } else b += '<p class="muted">' + (blind(d, 'manual') ? 'Свои записи сейчас не прочитать, они не пропали.' : 'Своих записей нет.') + '</p>';
    const taken = markRecs(d);
    if (taken.length) {
        b += '<p>Камеры по отметкам из машины:</p><div class="wrap"><table><tr><th>Тип</th><th>Лимит</th><th>Направление</th><th>Страна</th><th></th><th></th></tr>';
        taken.slice(0, 500).forEach((x) => {
            b += '<tr><td>' + esc(TYPE_RU[x.rec.type]) + '</td><td>' + (x.rec.maxspeed ? nf(x.rec.maxspeed) + ' км/ч' : '—') + '</td><td>' + esc(dirText(x.rec.bearing, x.rec.bidir)) + '</td><td>' + esc(ccName(x.rec.cc)) + '</td><td>' +
                mapLink(x.rec.lat, x.rec.lon) + '</td><td><form method="post" action="/cams/unhide">' + markIn(x) + '<button>Удалить</button></form></td></tr>';
        });
        b += '</table></div>';
        if (taken.length > 500) b += '<p class="muted">Показаны 500 последних из ' + nf(taken.length) + '.</p>';
    }
    b += '<form method="post" action="/cams/manual_add" class="box" style="display:block"><b>Добавить</b><br>' +
        '<select name="t">' + S.TYPES.map((k) => '<option value="' + k + '">' + TYPE_RU[k] + '</option>').join('') + '</select> ' +
        'место <input name="p" size="22" placeholder="44.81234, 20.45678"> конец участка <input name="e" size="22" placeholder="только для участка"><br>' +
        'лимит <input name="v" size="3"> направление <input name="d" size="5" placeholder="0–359, оба"> страна <select name="c"><option value="">по месту</option>' +
        S.COUNTRIES.map((c) => '<option value="' + c.cc + '">' + esc(c.ru) + '</option>').join('') + '</select> ' +
        '<label><input type="checkbox" name="u" value="1"> неофициально</label><br>заметка <input name="n" size="40" maxlength="80"> <button>Добавить</button></form>';

    // 6. hidden
    const hidden = Array.isArray(sum.hidden) ? sum.hidden : [];
    b += '<h2 id="unhidden">Скрытые</h2>';
    if (!hidden.length) b += '<p class="muted">Скрытых камер нет.</p>';
    else {
        b += '<div class="wrap"><table><tr><th>Тип</th><th>Лимит</th><th>Страна</th><th></th><th></th></tr>';
        hidden.slice(0, 200).forEach((x) => {
            if (!x || typeof x !== 'object' || !S.MARK_RE.test(String(x.mark)) || !(num(x.lat) !== null && num(x.lon) !== null)) return;
            b += '<tr><td>' + esc(TYPE_RU[x.type] || String(x.type)) + '</td><td>' + (num(x.maxspeed) ? nf(x.maxspeed) + ' км/ч' : '—') + '</td><td>' + esc(ccName(x.cc)) + '</td><td>' + mapLink(x.lat, x.lon) +
                '</td><td><form method="post" action="/cams/unhide">' + markIn({ id: x.mark, car: S.CAR_RE.test(String(x.car)) ? x.car : '' }) + '<button>Вернуть</button></form></td></tr>';
        });
        b += '</table></div>';
    }

    // 7. packs
    b += '<h2>Пакеты</h2>';
    const names = Object.keys(sets).sort((a, c) => (a.length - c.length) || (a < c ? -1 : 1));
    if (!names.length) b += '<p class="muted">Пакетов пока нет.</p>';
    else {
        b += '<div class="wrap"><table><tr><th>Набор</th><th>№</th><th>Камер</th><th>Размер</th><th>Собран</th></tr>';
        names.forEach((s) => { const e = sets[s]; b += '<tr><td>' + esc(s) + '</td><td>' + nf(e.serial) + '</td><td>' + nf(e.count) + '</td><td>' + kb(e.bytes) + '</td><td>' + esc(when(Date.parse(e.built))) + '</td></tr>'; });
        b += '</table></div>';
    }
    // the self-check: one camera twice in a pack (15 m, 30 m across a border)
    if (md.dups) b += '<p class="' + md.dups.tone + '">' + esc(md.dups.text) + '</p>';

    // 8. footer
    md.footer.forEach((t) => { b += '<p class="muted">' + esc(t) + '</p>'; });
    return b;
}

/**
 * The page as data for the new page (lib/ui_web.js): model()'s words, the tables' fields, what the forms offer. The
 * same rules as render: coordinates only where the old page has them (a «на карте» link, a mark's form), the owner's
 * camera files as counts only.
 */
function data(d, m) {
    const md = model(d, m);
    const { when, day, age, sum, sc, sets, eff, mg } = md.ctx;
    const ss = sum.sources && typeof sum.sources === 'object' ? sum.sources : {};
    const countries = S.COUNTRIES.map((c) => {
        const e = eff.countries[c.cc];
        const x = sc[c.cc] && typeof sc[c.cc] === 'object' ? sc[c.cc] : {};
        const t = x.types && typeof x.types === 'object' ? x.types : {};
        const srcs = x.sources && typeof x.sources === 'object' ? Object.keys(x.sources).sort().map((s) => srcName(s) + ' ' + nf(x.sources[s])).join(', ') : '';
        return {
            cc: c.cc, ru: c.ru, mode: e.mode, mobile: !!e.mobile, fetch: !!e.fetch, total: num(x.total) || 0, hidden: num(x.hidden) || 0,
            types: { fixed: num(t.fixed) || 0, red_light: num(t.red_light) || 0, average_section: num(t.average_section) || 0, mobile_zone: num(t.mobile_zone) || 0, zone: num(t.zone) || 0 },
            sources: srcs, fresh: age(num(x.fresh)), legal: c.legal, legalRu: LEGAL_RU[c.legal] || c.legal,
            note: c.legal === 'unclear' ? c.note_ru.replace(/^Неясно[.,:]?\s*/, '') : c.note_ru
        };
    });
    const sources = S.SOURCES.map((s) => {
        const x = ss[s.id] && typeof ss[s.id] === 'object' ? ss[s.id] : {};
        const y = mg[s.id] && typeof mg[s.id] === 'object' ? mg[s.id] : {};
        return {
            id: s.id, ru: s.ru, lic: s.lic_ru || s.attribution, link: s.link, file: s.kind === 'file',
            last: s.kind === 'file' ? (num(x.last_ok) > 0 ? day(x.last_ok) : '—') : when(num(x.last_ok)),
            count: num(x.count) || 0, merged: num(y.merged) || 0, added: num(y.added) || 0, on: !!eff.sources[s.id]
        };
    });
    const pending = d.marks.marks.filter((x) => x.state === 'pending').sort((a, b2) => b2.t - a.t);
    const marks = pending.slice(0, 200).map((x) => {
        const v = seenOf(d, x);
        const near = v && v.near && typeof v.near === 'object' ? v.near : null;
        let accept = null;
        if (x.kind === 'not_here') accept = near ? { hide: true } : null;
        else {
            // the driver presses after passing: the point goes back along the course by 2 s at the speed
            const back = typeof x.hdg === 'number' && x.kmh > 0 ? G.dest(x.lat, x.lon, (x.hdg + 180) % 360, x.kmh / 3.6 * 2) : [x.lat, x.lon];
            accept = {
                kinds: (x.kind === 'mobile' ? ['mobile_zone', 'zone'] : ['fixed', 'red_light', 'mobile_zone', 'zone']).map((k) => ({ k, ru: TYPE_RU[k] })),
                t: x.kind === 'mobile' ? 'mobile_zone' : 'fixed', p: back[0].toFixed(6) + ', ' + back[1].toFixed(6),
                v: near && num(near.lim) ? String(near.lim) : '', d: typeof x.hdg === 'number' ? String(x.hdg) : '', c: v && S.CC_RE.test(String(v.cc)) ? v.cc : ''
            };
        }
        return {
            id: x.id, car: x.car, when: when(x.t), kind: x.kind, kindRu: KIND_RU[x.kind] || x.kind, kmh: num(x.kmh), lat: x.lat, lon: x.lon,
            near: near ? (TYPE_RU[near.type] || String(near.type)) + (num(near.lim) ? ' ' + nf(near.lim) + ' км/ч' : '') + ', ' + nf(near.d) + ' м' : (v ? 'нет в 300 м' : 'сборщик ещё не смотрел'),
            accept
        };
    });
    const manual = d.manual.items.slice(0, 500).map((x) => ({
        id: x.id, type: x.type, typeRu: TYPE_RU[x.type] || x.type, unofficial: !!x.unofficial, maxspeed: x.maxspeed || 0, dir: dirText(x.bearing, x.bidir),
        cc: x.cc, ccRu: ccName(x.cc), note: x.note || '', lat: x.lat, lon: x.lon
    }));
    const taken = markRecs(d);
    const accepted = taken.slice(0, 500).map((x) => ({
        id: x.id, car: x.car, typeRu: TYPE_RU[x.rec.type] || x.rec.type, maxspeed: x.rec.maxspeed || 0, dir: dirText(x.rec.bearing, x.rec.bidir), ccRu: ccName(x.rec.cc), lat: x.rec.lat, lon: x.rec.lon
    }));
    const hidden = (Array.isArray(sum.hidden) ? sum.hidden : []).slice(0, 200)
        .filter((x) => x && typeof x === 'object' && S.MARK_RE.test(String(x.mark)) && num(x.lat) !== null && num(x.lon) !== null)
        .map((x) => ({ mark: x.mark, car: S.CAR_RE.test(String(x.car)) ? x.car : '', typeRu: TYPE_RU[x.type] || String(x.type), maxspeed: num(x.maxspeed) || 0, ccRu: ccName(x.cc), lat: x.lat, lon: x.lon }));
    const packs = md.names.map((s) => { const e = sets[s]; return { set: s, serial: num(e.serial), count: num(e.count), size: kb(e.bytes), built: when(Date.parse(e.built)) }; });
    return {
        message: md.message, lines: md.lines, attention: md.attention, files: md.files, dups: md.dups, footer: md.footer,
        countries, sources, marks, marksTotal: blind(d, 'marks') ? null : pending.length, marksCars: markCars(pending), accepted, acceptedTotal: taken.length, manual, manualTotal: blind(d, 'manual') ? null : d.manual.items.length, hidden, packs,
        choices: { types: S.TYPES.map((k) => ({ k, ru: TYPE_RU[k] })), modes: S.MODES.map((mo) => ({ mo, ru: MODE_RU[mo] })), countries: S.COUNTRIES.map((c) => ({ cc: c.cc, ru: c.ru })) }
    };
}

module.exports = { render, model, data, MSG, TYPE_RU, MODE_RU, KIND_RU, CAR_PACK_MAX };
