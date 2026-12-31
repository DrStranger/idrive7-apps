'use strict';
/**
 * bmw_text.js - the words the owner reads about BMW CarData (server/CARDATA.md): how the connection is, the lines under the block «По
 * данным BMW», the car in words, the answers to the block's buttons, the three Telegram messages. Russian, plain text, written once: the
 * helper (server/cardata/) sends states, numbers and times, never a sentence. Never a place: none is asked of BMW. Pure.
 *
 *   const W = require('./bmw_text').make({ shortTime, domain });      shortTime(ms) -> '24.12 18:42' in RECV_TZ (report_text.js); domain: RECV_DOMAIN
 *   W.note(key, t)                       a row of the connection's table: { tone: 'info' | 'warn' | 'ok', title: '...' | null, text: '...' }
 *   W.stream(st), W.poll(api), W.warns(lock, open, bound)      the lines under the block (st, api: of bmw_state.js cleanStatus)
 *   W.part(name)                         one of the ten parts
 *   W.head(lock), W.sub({ open, shut, unknown }), W.behind(heard, tripEnd), W.silent(days), W.service(km, ym, ymNow)     the car
 *   W.lockMessage(lock, at), W.openMessage(parts, at), W.lostMessage()                 Telegram: plain text, the last line only with a domain
 *   MSG       after a button (/car?m=<code>)
 *   PART_RU   the ten parts; BMW's keys say the driver's and the passenger's side, not left and right: right for either steering side
 *   LABEL     what the old page writes around the figures (the new one has the same words: web/src/pages/car-bmw.tsx)
 */
const X = require('./report_text');

const PART_RU = Object.freeze({
    door_fd: 'дверь водителя', door_fp: 'дверь пассажира', door_rd: 'задняя дверь за водителем', door_rp: 'задняя дверь за пассажиром',
    win_fd: 'окно водителя', win_fp: 'окно пассажира', win_rd: 'заднее окно за водителем', win_rp: 'заднее окно за пассажиром',
    boot: 'багажник', hood: 'капот'
});
const MONTH_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const HEAD = { locked: 'Машина закрыта', unlocked: 'Машина не закрыта', partly: 'Машина закрыта не полностью' };
const HEAD_NONE = 'Закрыта ли машина, BMW не сообщил';
const FOLDERS = 'mkdir -p data/cams/in data/tg data/cardata/in bmw-keys && sudo chown -R 1000:1000 data bmw-keys';      // the owner's command (README)
const LOGS = 'docker compose ps cardata; docker compose logs cardata';

/** /car after one of the block's buttons (?m=). */
const MSG = Object.freeze({
    bmw_connect: 'Запросил код у BMW: он появится здесь через несколько секунд.',
    bmw_cancel: 'Подключение отменено.',
    bmw_disconnect: 'Отключаю BMW: сервер забудет вход через несколько секунд.',
    bmw_forget: 'Удаляю вход BMW с сервера: это займёт несколько секунд.',
    bmw_refresh: 'Спрашиваю BMW. Новые данные появятся через несколько секунд.',
    bmw_fresh: 'Данные уже свежие: BMW спрашивали меньше двух минут назад.',
    bmw_often: 'Кнопка «Обновить» на сегодня израсходована: BMW даёт 50 запросов в сутки. Сервер продолжит опрашивать сам.',
    bmw_limit: 'Запросы к BMW на сегодня кончились. Сервер спросит сам, когда BMW снова ответит.',
    bmw_busy: 'Прошлая кнопка ещё выполняется. Подождите несколько секунд.',
    bmw_no: 'Сейчас так нельзя: обновите страницу.',
    bmw_noid: 'Сначала впишите RECV_BMW_CLIENT_ID в файл .env на сервере (README, раздел «Данные BMW»).',
    bmw_down: 'Модуль BMW не отвечает, сейчас это не сделать. На сервере: docker compose ps cardata',
    bmw_nodir: 'Нет доступа к папке data/cardata на сервере. На сервере: mkdir -p data/cardata/in && sudo chown -R 1000:1000 data'
});

const LABEL = Object.freeze({
    title: 'По данным BMW', at: 'Данные на ', fuel: 'В баке', range: 'Запас хода', odo: 'Пробег', volt: 'Бортовая сеть',
    tyres: 'Шины, бар', target: 'норма', tyresHint: 'Как показывает машина; норма задана в ней самой',
    service: 'Следующее ТО по BMW', faults: 'Сохранённых ошибок', faultsHint: 'Записи в памяти блоков машины, не обязательно неисправности',
    faultsShow: 'Показать, что это за ошибки', faultsNote: 'Запись в памяти ещё не поломка: блоки помнят и старое, например разряженный аккумулятор или рывок связи.', faultsGone: 'Больше не сообщает',
    faultsCare: Object.freeze({ show: 'показать мастеру', soon: 'не откладывать' }), faultsNew: 'новая', faultsNo: 'Расшифровки нет', faultsWait: 'Ищу, что это значит', faultsBusy: 'Ищу расшифровку новых кодов…',
    faultsSure: Object.freeze({ known: 'по описанию BMW-сообщества', likely: 'похоже на это, точно не подтверждено' }), faultsClaude: 'нашёл Claude',
    faultsCut: (n, of) => 'BMW прислал не все коды' + (n < of ? ': ' + n + ' из ' + of : '') + '. Что в остальных, неизвестно.', faultsBack: 'вернулась ', faultsTimes: (n) => ' (уже ' + n + '-й раз)', faultsSoon: (n) => ', не откладывать: ' + n,
    faultsOwn: 'Память ошибок', faultsBmw: 'по описанию BMW', faultsCar: 'Прочитано в машине ', faultsOld: 'По данным BMW, ', faultsNow: 'есть сейчас', faultsWas: 'сейчас нет', faultsOnly: 'только по данным BMW', faultsSeen: 'видели в машине ',
    faultsClear: 'Ошибок в памяти нет.', faultsNone: 'Память ошибок: записей нет', faultsAway: 'Уже не в памяти', faultsNowNote: '«Есть сейчас» значит, что блок видел неисправность, когда память читали. Остальное блоки только помнят.',
    // with a unit that did not answer it is never «нет»; the airbags, the brakes, the steering are named in the closed line already
    faultsPart: 'Память ошибок: прочитано не всё', faultsPartToo: 'прочитано не всё', faultsHeard: 'Блоки, которые ответили, ошибок не помнят.',
    faultsMute: (names) => X.plural(names.length, 'не ответил', 'не ответили', 'не ответили') + ': ' + names.join(', '),
    // names: of those that matter most, never all of a long list
    faultsDeaf: (n, names) => X.plural(n, 'Не ответил', 'Не ответили', 'Не ответили') + (names && names.length ? ': ' + names.slice(0, 4).join(', ') + (n > Math.min(4, names.length) ? ' и ещё ' + (n - Math.min(4, names.length)) : '')
        : ' ' + n + ' ' + X.plural(n, 'блок', 'блока', 'блоков')) + '. Что в ' + (n === 1 ? 'нём' : 'них') + ', неизвестно.',
    faultsWiped: (day, c) => 'Сброшено ' + day + ': ' + (c.n ? c.n + ' ' + X.plural(c.n, 'запись', 'записи', 'записей') : c.units + ' ' + X.plural(c.units, 'блок', 'блока', 'блоков')) +
        (!c.n ? '' : ', ' + (c.back === 0 ? 'ничего не вернулось' : X.plural(c.back, 'вернулась', 'вернулось', 'вернулось') + ' ' + c.back)) + '.',
    nums: 'Числа: на ', code: (min) => 'Код · ещё ' + min + ' мин',
    refresh: 'Обновить', connect: 'Подключить BMW', disconnect: 'Отключить BMW', cancel: 'Отменить', open: 'Открыть сайт BMW',
    ask: 'Отключить BMW? Сервер забудет вход. Чтобы вернуть, придётся подтверждать на сайте BMW заново.', yes: 'Да, отключить'
});

/** The connection, state by state: key -> (t, at) -> [tone, title, text]. t: the times a row names (ms or null), at: shortTime. */
const NOTES = {
    none: () => ['info', 'Модуль BMW ещё не отвечал', 'На сервере: ' + LOGS + '. Если папок нет: ' + FOLDERS],
    stale: (t, at) => ['warn', 'Модуль BMW не отвечает с ' + at(t.at), 'Ниже то, что он успел узнать. На сервере: ' + LOGS],
    late: () => ['warn', 'Модуль BMW не взял запрос', 'Подождите минуту; если ничего не изменится, на сервере: docker compose logs cardata'],
    pend_connect: () => ['info', null, 'Запрашиваю код у BMW…'],
    pend_disconnect: () => ['info', null, 'Отключаю…'],
    pend_refresh: () => ['info', null, 'Спрашиваю BMW…'],
    off_no_id: () => ['info', null, 'BMW не подключён. Сервер может между поездками узнавать у BMW, закрыта ли машина, сколько топлива и какое давление в шинах. Как подключить: README, раздел «Данные BMW».'],
    off_kept: () => ['warn', 'BMW выключен, но вход остался на сервере', 'Строка RECV_BMW_CLIENT_ID в .env пустая или с ошибкой, у BMW сервер ничего не спрашивает. Ключи от прежнего подключения и VIN лежат в папке bmw-keys. ' +
        'Чтобы удалить их, нажмите «Отключить BMW». Сам доступ отзовите в кабинете BMW CarData. Чтобы подключить снова, впишите верный Client ID.'],
    off_bad_id: () => ['warn', 'Client ID вписан с ошибкой', 'В файле .env на сервере строка RECV_BMW_CLIENT_ID должна быть такой, как её показывает кабинет BMW CarData: буквы, цифры и дефисы, без кавычек и пробелов. Поправьте и выполните docker compose up -d'],
    off_keys_dir: () => ['warn', 'Модуль BMW не может писать в папку bmw-keys', 'На сервере: mkdir -p bmw-keys && sudo chown -R 1000:1000 bmw-keys, затем docker compose restart cardata'],
    ready: () => ['info', 'BMW ещё не подключён', 'Нажмите «Подключить BMW»: сервер получит у BMW код, а вы подтвердите его на сайте BMW под своей учётной записью. Пароль от BMW серверу не нужен.'],
    ready_expired: () => ['warn', 'Код не подтвердили вовремя', 'Он больше не действует. Нажмите «Подключить BMW» и получите новый.'],
    ready_denied: () => ['warn', 'На сайте BMW подключение отклонили', 'Если это вышло случайно, нажмите «Подключить BMW» ещё раз.'],
    ready_refused: () => ['warn', 'BMW не выдал код', 'Проверьте в кабинете BMW CarData: Client ID в файле .env тот же, что там, и у него включены «CarData API» и «CarData Stream». Потом нажмите «Подключить BMW» ещё раз.'],
    ready_net: () => ['warn', 'BMW сейчас не отвечает', 'Попробуйте через несколько минут.'],
    ready_often: () => ['warn', 'Кодов запрошено слишком много', 'Подождите час и нажмите «Подключить BMW».'],
    ready_changed: () => ['warn', 'Client ID в .env изменился', 'Прежний вход относился к другому Client ID, сервер его забыл. Нажмите «Подключить BMW».'],
    wait_link: () => ['info', 'Подтвердите доступ на сайте BMW', '1. Нажмите «Открыть сайт BMW». 2. Войдите под своей учётной записью BMW. 3. Сверьте код и подтвердите. Эта страница обновится сама.'],
    wait_code: () => ['info', 'Подтвердите доступ на сайте BMW', '1. Откройте страницу подтверждения BMW: её адрес есть в кабинете BMW CarData. 2. Войдите под своей учётной записью BMW. 3. Введите этот код и подтвердите. Эта страница обновится сама.'],
    on_setup: () => ['ok', null, 'Подключено. Спрашиваю у BMW первые данные…'],
    on_no_car: () => ['warn', 'BMW не показывает серверу вашу машину', 'В учётной записи BMW нет машины, у которой вы основной пользователь. Проверьте это в приложении My BMW и нажмите «Обновить».'],
    on_many: () => ['warn', 'В учётной записи BMW несколько машин', 'Эта версия сервера работает с одной машиной в учётной записи. Если лишнюю убрали из учётной записи, нажмите «Обновить».'],
    on_denied: (t, at) => ['warn', 'BMW не отдаёт данные машины', 'В кабинете BMW CarData у вашего Client ID должен быть включён «CarData API». Если его включили после подключения: нажмите «Отключить BMW», затем «Подключить BMW».' +
        (t.next === null ? '' : ' Следующая попытка сервера ' + at(t.next) + '.')],
    on_full: () => ['warn', 'У BMW заняты все 10 наборов данных', 'Их создают программы с доступом к CarData. Удалите лишние в кабинете BMW CarData и нажмите «Обновить».'],
    on_limit: (t, at) => ['warn', 'Запросы к BMW на сегодня кончились', 'BMW даёт 50 в сутки. ' + (t.rest === null ? 'Сервер спросит снова позже.' : 'Сервер спросит снова ' + at(t.rest) + '.') +
        ' Поток, если он подключён, работает как обычно.'],
    on_net: (t, at) => ['warn', t.ok === null ? 'BMW не отвечает' : 'BMW не отвечает с ' + at(t.ok),
        (t.next === null ? 'Сервер пробует сам.' : 'Сервер пробует сам, следующая попытка ' + at(t.next) + '.') + ' Ниже последние данные.'],
    on_quota: (t, at) => ['warn', 'Запросы к BMW на сегодня израсходованы', t.next === null ? 'Сервер продолжит сам.' : 'Сервер продолжит сам ' + at(t.next) + '.'],
    on_empty: () => ['info', null, 'BMW пока ничего не сообщил об этой машине. Данные появятся, когда машину закроют после поездки.'],
    lost: () => ['warn', 'Доступ к BMW пропал', 'BMW больше не принимает вход сервера: подключение отозвали в кабинете BMW, сменили Client ID или сервер был выключен больше двух недель. ' +
        'Нажмите «Подключить BMW» заново. Ниже последние данные, они больше не обновляются.']
};

function make(opts) {
    const o = opts || {};
    const at = o.shortTime;
    /** «24.12 в 18:42», as the note of a login writes a time. */
    const atIn = (ms) => at(ms).replace(' ', ' в ');
    const link = o.domain ? '\nhttps://' + o.domain + '/car' : '';
    const names = (parts) => parts.map((p) => PART_RU[p]).join(', ');

    function note(key, t) {
        const row = NOTES[key](t || {}, at);
        return { tone: row[0], title: row[1], text: row[2] };
    }

    /** The stream's line, or null when there is nothing to say of it (not connected to BMW, or no car yet). */
    function stream(s) {
        const next = (words) => (s.next === null ? '' : words + at(s.next) + '.');
        if (s.state === 'up' && s.proved) return 'Поток BMW: подключён' + (s.msg === null ? '.' : ', последнее сообщение ' + at(s.msg) + '.');
        if (s.state === 'up' && s.odd !== null && (s.msg === null || s.odd > s.msg)) return 'Поток BMW: подключён, сообщения приходят, но сервер не понимает их формат. Это исправит обновление сервера. Пока работает опрос.';
        if (s.state === 'up' && s.msg === null) return 'Поток BMW: подключён, сообщений пока не было. Они приходят, когда машину открывают, закрывают или заводят. Пока работает опрос.';
        if (s.state === 'up') return 'Поток BMW: подключён, но замок и двери по нему не приходят. Отметьте эти данные для потока в кабинете BMW CarData (README, раздел «Данные BMW»). Пока работает опрос.';
        if (s.state === 'wait') return 'Поток BMW: ждёт связи' + (s.next === null ? '.' : ', следующая попытка ' + at(s.next) + '.') + ' Пока работает опрос.';
        if (s.state === 'unset') return 'Поток BMW: не настроен в кабинете BMW (у этого Client ID нет «CarData Stream»). Работает опрос. Как включить: README, раздел «Данные BMW»; после этого BMW нужно подключить заново.';
        if (s.state === 'refused') return 'Поток BMW: BMW отказал, вероятно есть другое подключение (у BMW оно одно на учётную запись) или поток не настроен в кабинете.' + next(' Следующая попытка ') + ' Пока работает опрос.';
        return null;
    }

    /** How often BMW is asked and how much of the day's 50 requests is used. */
    function poll(a) {
        const used = ' Запросов за сутки: ' + a.used + ' из 50.';
        return a.ok === null ? 'Опроса BMW ещё не было.' + used : 'Опрос BMW: раз в ' + (a.every_s === 10800 ? '3 часа' : '36 минут') + ', последний ' + at(a.ok) + '.' + used;
    }

    /** What Telegram will be told: by the two switches of .env, whether there is a chat to tell, and whether BMW tells when the car is in use. */
    function warns(lock, open, bound, sees) {
        if (!lock && !open) return 'Предупреждения в Telegram выключены в .env.';
        if (!bound) return 'Предупреждать некуда: Telegram не привязан (страница «Telegram»).';
        const what = lock && open ? 'Если машина простоит незакрытой или с чем-то открытым 10 минут, сервер напишет в Telegram.'
            : lock ? 'Если машина простоит незакрытой 10 минут, сервер напишет в Telegram.' : 'Если у машины что-то останется открытым на 10 минут, сервер напишет в Telegram.';
        return what + (sees ? '' : ' Пока BMW не присылает зажигание по потоку, сообщение может прийти и на короткой остановке.');
    }

    const head = (lock) => HEAD[lock] || HEAD_NONE;

    /** The doors, the windows, the boot and the bonnet in one line; null when BMW said nothing of any. */
    function sub(p) {
        const none = p.unknown.length ? 'Нет данных: ' + names(p.unknown) : '';
        if (p.open.length) return 'Открыто: ' + names(p.open) + (none && '. ' + none);
        if (!p.unknown.length) return 'Двери, окна, багажник и капот закрыты';
        return p.shut.length ? 'Открытого нет. ' + none : null;
    }

    /** BMW's picture is older than the end of a trip the server has. */
    const behind = (heard, tripEnd) => ({
        tone: 'warn', title: 'Данные BMW старше последней поездки',
        text: 'BMW получил их ' + at(heard) + ', а поездка закончилась ' + at(tripEnd) + '. Как машина стоит сейчас, по ним не понять.'
    });
    /** The car has not reported to BMW for days: as it should be while it stands. */
    const silent = (days) => ({
        tone: 'info', title: null,
        text: 'Машина не выходила на связь с BMW ' + days + ' ' + X.plural(days, 'день', 'дня', 'дней') + '. Если она всё это время стоит, так и должно быть: BMW получает данные, когда машину закрывают после поездки.'
    });

    /**
     * The next service as BMW counts it. km: the kilometres left (below 0: overdue) or null; ym: the month it is due as YYYYMM or null;
     * ymNow: this month. One of the two is there. -> { text, late }: what is overdue is said alone.
     */
    function service(km, ym, ymNow) {
        const month = (v) => MONTH_IN[v % 100 - 1] + ' ' + Math.floor(v / 100);
        const kmLate = km !== null && km < 0, ymLate = ym !== null && ym < ymNow;
        const late = [kmLate ? 'пробег вышел: лишних ' + X.thousands(-km) + ' км' : null, ymLate ? 'срок прошёл в ' + month(ym) : null].filter(Boolean);
        if (late.length) return { text: late.join(', и '), late: true };
        return { text: [km === null ? null : 'через ' + X.thousands(km) + ' км', ym === null ? null : 'в ' + month(ym)].filter(Boolean).join(' или '), late: false };
    }

    /** «Машина не закрыта»: lock 'unlocked' or 'partly'; when: BMW's own time of that. */
    const lockMessage = (lock, when) => '⚠ ' + (lock === 'partly' ? HEAD.partly : HEAD.unlocked) + '\nТак BMW сообщил ' + atIn(when) + ', новее данных о замке нет. Закрыть можно в приложении My BMW.' + link;
    /** «Открыто: …»: parts in their order; when: BMW's time of the one opened last. */
    const openMessage = (parts, when) => '⚠ Открыто: ' + names(parts) + '\nТак BMW сообщил ' + atIn(when) + ', новее данных об этом нет.' + link;
    const lostMessage = () => '⚠ Сервер потерял доступ к BMW\nДанные о машине не обновляются, предупреждений «не закрыта» и «открыто» пока не будет. Подключите BMW заново на странице «Состояние».' + link;

    return { part: (p) => PART_RU[p], note, stream, poll, warns, head, sub, behind, silent, service, lockMessage, openMessage, lostMessage };
}

module.exports = { make, MSG, PART_RU, LABEL };
