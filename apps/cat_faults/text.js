'use strict';
/**
 * text.js - every word of the page, English and Russian, by a short name. L(name, ...) fills {0} {1}; N(name, n) picks the
 * form for a number (English one | many, Russian one | few | many). lang() follows iDrive or the page's own setting (the
 * kit's i18n). tools/faults_app_check.js draws every view in both languages and measures every text.
 */
let i18n = null;
try { i18n = require('./kit/i18n'); } catch (e) { i18n = null; }

const W = {
    back: ['Back', 'Назад'],
    example: ['EXAMPLE', 'ПРИМЕР'],
    // the list
    read: ['Read', 'Прочитать'],
    readAgain: ['Read again', 'Прочитать снова'],
    reading: ['Reading…', 'Читаю…'],
    notMoving: ['Not while driving', 'На ходу не читаю'],
    clearAll: ['Clear everything', 'Сбросить всё'],
    history: ['History', 'История'],
    settings: ['Settings', 'Настройки'],
    thereNow: ['{0} there now', '{0} есть сейчас'],
    noneNow: ['none there now', 'сейчас ни одной'],
    noneThen: ['none there at the read', 'при чтении ни одной'],
    readAt: ['Read {0}', 'Прочитано {0}'],
    today: ['today at {0}', 'сегодня в {0}'],
    dayAt: ['{0} at {1}', '{0} в {1}'],
    utc: ['{0} UTC', '{0} UTC'],
    oldList: ['This list is from {0}.', 'Этот список от {0}.'],
    noFaults: ['No faults', 'Ошибок нет'],
    noFaultsThen: ['There were none', 'Ошибок не было'],
    unknownNow: ['What is there now is not known.', 'Что сейчас, неизвестно.'],
    notAll: ['Read in part', 'Прочитано не всё'],
    noneSeen: ['Nothing found', 'Записей не видно'],
    unread: ['Not read: {0}. What they have stored is not known.', 'Не прочитаны: {0}. Что в них, неизвестно.'],
    unreadOne: ['Not read: {0}. What it has stored is not known.', 'Не прочитан: {0}. Что в нём, неизвестно.'],
    sleepNote: ['The ignition was off, so part of the units slept. Switch it on: Start without the brake; if that is not enough, three times quickly. Then read again.', 'Зажигание было выключено, и часть блоков спала. Включи его: «Старт» без тормоза, а если мало, три раза быстро. Потом прочитай снова.'],
    stateNote: ['The car did not say whether the ignition was on. With it off part of the units sleep.', 'Машина не сказала, было ли включено зажигание. Без него часть блоков спит.'],
    wasOff: ['The ignition was off', 'Зажигание было выключено'],
    wasOffNote: ['Part of the units slept. Start without the brake, or three times quickly; then read again.', 'Часть блоков спала. «Старт» без тормоза или три раза быстро, потом прочитай снова.'],
    unitOf: ['Unit {0}', 'Блок {0}'],
    noText: ['No explanation', 'Расшифровки нет'],
    maybe: ['Probably: {0}', 'Предположительно: {0}'],
    now: ['there now', 'есть сейчас'],
    was: ['was, not now', 'была, сейчас нет'],
    seen: ['seen once', 'замечена раз'],
    // the same in a list that is of before
    nowThen: ['there at the read', 'была при чтении'],
    wasThen: ['was there before', 'была раньше'],
    seenThen: ['seen once', 'замечена раз'],
    // instead of the list
    ignition: ['Switch the ignition on', 'Включи зажигание'],
    ignitionNote: ['The car\'s units are silent. Press Start without the brake pedal and wait a few seconds. If that is not enough, press it three times quickly, again without the brake.', 'Блоки машины молчат. Нажми «Старт» без тормоза и подожди пару секунд. Если не помогло, нажми его три раза быстро, тоже без тормоза.'],
    ignitionShort: ['Start without the brake; if that is not enough, three times quickly. Then read.', '«Старт» без тормоза; если мало, три раза быстро. Потом прочитай.'],
    speedNote: ['The car does not say yet whether it stands or drives. Press Start without the brake; if that is not enough, three times quickly.', 'Машина ещё не говорит, стоит она или едет. Нажми «Старт» без тормоза; если мало, три раза быстро.'],
    movingNote: ['I read when the car stands.', 'Прочитаю, когда машина остановится.'],
    movingShort: ['Stop first, then read.', 'Остановись, потом прочитай снова.'],
    noLink: ['No link to the units', 'Нет связи с блоками'],
    noLinkNote: ['The head unit does not let the request through. Try again in a minute.', 'Головное устройство не пропускает запрос. Попробуй ещё раз через минуту.'],
    noLinkShort: ['Try again in a minute.', 'Попробуй ещё раз через минуту.'],
    broke: ['The read broke off', 'Чтение прервалось'],
    brokeNote: ['Press "{0}".', 'Нажми «{0}».'],
    asleep: ['The car goes to sleep', 'Машина засыпает'],
    asleepNote: ['I leave it alone. Switch the ignition on and read again.', 'Не мешаю ей. Включи зажигание и прочитай снова.'],
    waiting: ['One moment', 'Секунду'],
    waitingNote: ['Asking the car whether it stands.', 'Спрашиваю машину, стоит ли она.'],
    showExample: ['Show an example', 'Показать пример'],
    endExample: ['End the example', 'Закончить пример'],
    exampleNote: ['These are made-up faults, not your car\'s. Nothing is sent to the car.', 'Это выдуманные ошибки, не твоей машины. Машине ничего не отправляется.'],
    pageOf: ['Page {0} of {1}', 'Страница {0} из {1}'],
    touchHint: ['Here only the list: clearing needs the touch page.', 'Здесь только список: для сброса нужна страница с касанием.'],
    // one entry
    whatNow: ['It is there right now.', 'Она есть прямо сейчас.'],
    whatWas: ['It was there before, right now it is not.', 'Она была раньше, сейчас её нет.'],
    whatSeen: ['It was seen once and is not confirmed.', 'Замечена один раз, не подтверждена.'],
    whatNowThen: ['It was there at the read, {0}. Whether it is there now is not known.', 'Была при чтении, {0}. Есть ли она сейчас, неизвестно.'],
    whatWasThen: ['It was there before. At the read, {0}, it was not.', 'Она была раньше. При чтении, {0}, её не было.'],
    whatSeenThen: ['At the read, {0}: seen once and not confirmed.', 'При чтении, {0}: замечена один раз, не подтверждена.'],
    lamp: ['The unit asks for a warning lamp.', 'Блок просит зажечь лампу на приборах.'],
    guess: ['This is a guess: we found only one source.', 'Это предположение: источник нашёлся только один.'],
    guessOther: ['BMW says this of the same code in another unit. Here it may mean something else.', 'Так BMW описывает этот код у другого блока. Здесь он может значить другое.'],
    guessClaude: ['Claude found this on the web. It is not confirmed.', 'Это нашёл Claude в интернете. Точно не подтверждено.'],
    fromServer: ['The text came from your server.', 'Текст прислал твой сервер.'],
    noTextNote: ['We do not know what this code means in this unit. A workshop can look it up.', 'Что значит этот код в этом блоке, мы не знаем. Мастер найдёт по коду.'],
    careSoon: ['Better show it to a workshop soon.', 'Лучше скорее показать мастеру.'],
    careShow: ['Show it at your next workshop visit.', 'Покажи мастеру, когда будешь в сервисе.'],
    unitKept: ['WHAT THE UNIT KEPT', 'ЧТО ЗАПОМНИЛ БЛОК'],
    asking: ['Asking the unit…', 'Спрашиваю блок…'],
    askingAll: ['Asking the units…', 'Спрашиваю блоки…'],
    unitQuiet: ['The unit did not answer.', 'Блок не ответил.'],
    unitNothing: ['Nothing more about this fault.', 'Больше ничего об этой ошибке.'],
    unitLater: ['I ask the unit when the car stands and the ignition is on.', 'Спрошу блок, когда машина стоит и зажигание включено.'],
    bitDrive: ['Noticed since the ignition was switched on.', 'Замечена после включения зажигания.'],
    bitSince: ['Noticed at least once since the last clear.', 'Была хотя бы раз после прошлого сброса.'],
    bitUntested: ['Not checked again since the last clear.', 'После прошлого сброса ещё не проверялась.'],
    counters: ['Counters', 'Счётчики'],
    record: ['Snapshot', 'Снимок'],
    forWorkshop: ['The unit\'s own numbers, for a workshop.', 'Числа самого блока, для мастера.'],
    clearUnit: ['Clear this unit', 'Сбросить в этом блоке'],
    // the confirmation
    askAll: ['Clear the faults of every unit?', 'Сбросить ошибки во всех блоках?'],
    askUnit: ['Clear the faults of this unit?', 'Сбросить ошибки в этом блоке?'],
    everyUnit: ['This goes to every unit, also airbags and brakes.', 'Сброс получат все блоки, подушки и тормоза тоже.'],
    unreadToo: ['Not read: {0}. Their entries are not saved, and the clear goes to them too.', 'Не прочитаны: {0}. Их записи не сохранены, а сброс получат и они.'],
    unreadTooOne: ['Not read: {0}. Its entries are not saved, and the clear goes to it too.', 'Не прочитан: {0}. Его записи не сохранены, а сброс получит и он.'],
    saved: ['The list is saved, you can look at it later.', 'Список сохранён, его можно будет посмотреть.'],
    noCure: ['It does not repair the cause: if the defect is there, the fault comes back.', 'Причину это не чинит: если неисправность есть, ошибка вернётся.'],
    notBeforeService: ['Better not before a workshop visit: they need these entries.', 'Перед сервисом лучше не сбрасывать: мастеру нужны эти записи.'],
    notBeforeTest: ['Nor before an inspection: the car needs time to check its exhaust again.', 'Перед техосмотром тоже: машине нужно время, чтобы заново проверить выхлоп.'],
    danger: ['There is an active fault of {0}. Show it to a workshop first.', 'Есть действующая ошибка {0}. Сначала покажи мастеру.'],
    dangerThen: ['At the read there was an active fault of {0}. Show it to a workshop first.', 'При чтении была действующая ошибка {0}. Сначала покажи мастеру.'],
    ofAirbags: ['the airbags', 'подушек'], ofBrakes: ['the brakes', 'тормозов'], ofSteering: ['the steering', 'руля'],
    and: ['{0} and {1}', '{0} и {1}'],
    hold: ['Clear: hold for 2 seconds', 'Сбросить: держи 2 секунды'],
    holding: ['Hold…', 'Держи…'],
    letGo: ['Let go, and I clear', 'Отпусти, и сброшу'],
    pressAgain: ['Press once more to clear', 'Нажми ещё раз, и сброшу'],
    tapHint: ['Do not tap, hold it.', 'Не нажать, а подержать.'],
    keep: ['Do not clear', 'Не сбрасывать'],
    preparing: ['Reading once more first…', 'Сначала прочитаю заново…'],
    // while it clears
    clearing: ['Clearing', 'Сбрасываю'],
    toAll: ['Asked every unit at once.', 'Попросил все блоки сразу.'],
    toUnit: ['Now on its own: {0}.', 'Теперь отдельно: {0}.'],
    confirmed: ['{0} of {1} confirmed', 'подтверждено {0} из {1}'],
    leaveOn: ['Leave the ignition on and do not drive off.', 'Не выключай зажигание и не трогайся.'],
    stop: ['Stop', 'Остановить'],
    stopping: ['Stopping…', 'Останавливаю…'],
    checking: ['Checking: reading again', 'Проверяю: читаю заново'],
    // the result
    done: ['Done', 'Готово'],
    halted: ['Stopped', 'Остановлено'],
    notChecked: ['Not checked', 'Не проверено'],
    nothingDone: ['Nothing cleared', 'Не сбросилось'],
    gone: ['Cleared', 'Стёрто'],
    cameBack: ['Came back at once', 'Вернулось сразу'],
    kept: ['Not cleared', 'Не сбросилось'],
    goneNote: ['The unit confirmed it, and the new list does not have them.', 'Блок подтвердил, и в новом списке их нет.'],
    backNote: ['The defect is there now: show it to a workshop.', 'Неисправность есть сейчас: покажи мастеру.'],
    backWas: ['written again, not there now', 'записана снова, сейчас её нет'],
    backWasNote: ['They were written down again, but the defect is not there now.', 'Записаны снова, но сейчас неисправности нет.'],
    backSomeNote: ['There now: {0}. Show it to a workshop.', 'Есть сейчас: {0}. Покажи мастеру.'],
    // the same of a clear that is of before
    backNoteThen: ['The defect was there at the check: show it to a workshop.', 'При проверке неисправность была: покажи мастеру.'],
    backWasThen: ['written again, not there at the check', 'записана снова, при проверке её не было'],
    backWasNoteThen: ['They were written down again, but the defect was not there at the check.', 'Записаны снова, но при проверке неисправности не было.'],
    backSomeNoteThen: ['There at the check: {0}. Show it to a workshop.', 'При проверке были: {0}. Покажи мастеру.'],
    keptNote: ['These entries are still in the car.', 'Эти записи остались в машине.'],
    unsure: ['Not confirmed', 'Не подтверждено'],
    unsureNote: ['Whether anything is left there is not known. Read again later.', 'Осталось ли там что-то, неизвестно. Прочитай ещё раз позже.'],
    unchecked: ['I could not read again to check. Press "Read again" on the list.', 'Проверить не вышло. Нажми «Прочитать снова» в списке.'],
    unreadCleared: ['Also cleared, though not read before: {0}', 'Сброшены и те, кого не прочитал: {0}'],
    unreadClearedNote: ['What they had stored is not in the history.', 'Их записей в истории нет.'],
    stuck: ['May still be in service mode: {0}', 'Мог остаться в сервисном режиме: {0}'],
    stuckMaybe: ['A unit may still be in service mode', 'Блок мог остаться в сервисном режиме'],
    stuckNote: ['Switch the ignition off and on.', 'Выключи и снова включи зажигание.'],
    cutOff: ['The clear broke off', 'Сброс прервался'],
    cutOffNote: ['What was cleared is not known. The list before it is in the history.', 'Что успело стереться, неизвестно. Список до него есть в истории.'],
    toList: ['To the list', 'К списку'],
    more: ['and {0} more', 'и ещё {0}'],
    whySilent: ['did not answer', 'не ответил'],
    whyNotTried: ['was not asked', 'его не спрашивал'],
    whyUnseen: ['confirmed, but did not answer the check', 'подтвердил, но на проверку не ответил'],
    whyGone: ['did not confirm, but the entries are gone', 'не подтвердил, но записей больше нет'],
    whyConditions: ['refused: not possible in this state', 'отказал: сейчас не те условия'],
    whyBusy: ['refused: was busy', 'отказал: был занят'],
    whyLocked: ['refused: only a workshop can', 'отказал: это может только сервис'],
    whyNever: ['refused: cannot be cleared this way', 'отказал: так он не сбрасывается'],
    whyRefused: ['refused (reason {0})', 'отказал (причина {0})'],
    // the history
    historyHint: ['The last 20 reads and clears. Codes and times only.', 'Последние 20 чтений и сбросов. Только коды и время.'],
    historyEmpty: ['Nothing yet', 'Пока пусто'],
    hRead: ['Read', 'Чтение'],
    hBefore: ['List before a clear', 'Список перед сбросом'],
    hClear: ['Clear: every unit', 'Сброс: все блоки'],
    hClearUnit: ['Clear: {0}', 'Сброс: {0}'],
    hSums: ['cleared {0} · came back {1} · not cleared {2}', 'стёрто {0} · вернулось {1} · осталось {2}'],
    hUnsure: ['not confirmed {0}', 'не подтверждено {0}'],
    hStopped: ['stopped', 'остановлен'],
    // the settings
    oldToo: ['Show old ones too', 'Показывать и старые'],
    oldTooNote: ['Also what a unit noticed since the last clear but no longer counts as a fault. The next read shows them.', 'И то, что блок замечал после прошлого сброса, но уже не считает ошибкой. Появятся при следующем чтении.'],
    language: ['Language', 'Язык'],
    langAuto: ['As in iDrive', 'Как в iDrive'],
    version: ['Version {0}', 'Версия {0}'],
    knows: ['Explanations: {0} of our own, {1} from your server', 'Расшифровки: своих {0}, с твоего сервера {1}'],
    // why something cannot be cleared (clear.js REASONS) and why a clear was stopped
    no_page: ['The page was closed.', 'Страница была закрыта.'],
    no_stopped: ['You stopped it.', 'Ты сам остановил.'],
    no_no_read: ['It has to be read again first: with the ignition on.', 'Сначала прочитай заново, с включённым зажиганием.'],
    no_read_old: ['The list has got old. Read again.', 'Список устарел. Прочитай заново.'],
    no_not_saved: ['The list could not be saved, and without that I do not clear.', 'Список не сохранился, а без этого не сбрасываю.'],
    no_nothing: ['There is nothing to clear here.', 'Здесь нечего сбрасывать.'],
    no_speed: ['The car does not say whether it stands. Switch the ignition on.', 'Машина не говорит, стоит ли она. Включи зажигание.'],
    no_moving: ['The car is moving. Stop first.', 'Машина едет. Сначала остановись.'],
    no_state: ['The car\'s state is unknown. Switch the ignition on: Start without the brake; if that is not enough, three times quickly.', 'Состояние машины неизвестно. Включи зажигание: «Старт» без тормоза; если мало, три раза быстро.'],
    no_off: ['Switch the ignition on, do not start the engine: Start without the brake; if that is not enough, three times quickly.', 'Включи зажигание, мотор не заводи: «Старт» без тормоза; если мало, три раза быстро.'],
    no_starting: ['The engine is starting. Switch it off and the ignition on again.', 'Мотор запускается. Заглуши его и снова включи зажигание.'],
    no_ready: ['The car is ready to drive. Switch the engine off, then the ignition on: Start without the brake; if that is not enough, three times quickly.', 'Машина готова ехать. Заглуши мотор и включи зажигание: «Старт» без тормоза; если мало, три раза быстро.'],
    no_leaving: ['The car is switching off. Switch the ignition on again.', 'Машина выключается. Включи зажигание снова.'],
    no_rpm: ['The car does not say whether the engine is off. Switch the ignition on.', 'Машина не говорит, заглушен ли мотор. Включи зажигание.'],
    no_running: ['The car still reports engine speed. If the engine is off, wait a minute.', 'Машина ещё показывает обороты. Если мотор заглушен, подожди минуту.'],
    no_asleep: ['The car goes to sleep. Switch the ignition on.', 'Машина засыпает. Включи зажигание.'],
    no_token: ['The confirmation is too old. Start again.', 'Подтверждение устарело. Начни заново.'],
    no_link: ['The head unit did not let the request through.', 'Головное устройство не пропустило запрос.'],
    no_unsure: ['The head unit did not say whether the clear went out.', 'Головное устройство не сказало, ушёл ли сброс.'],
};

/** By number: English 'one|many', Russian 'one|few|many'. */
const P = {
    faults: ['{0} fault|{0} faults', '{0} ошибка|{0} ошибки|{0} ошибок'],
    inUnits: ['in {0} unit|in {0} units', 'в {0} блоке|в {0} блоках|в {0} блоках'],
    units: ['{0} unit|{0} units', '{0} блок|{0} блока|{0} блоков'],
    heard: ['{0} unit answered|{0} units answered', 'ответил {0} блок|ответили {0} блока|ответили {0} блоков'],
    quiet: ['no answer from {0} unit|no answer from {0} units', 'не ответил {0} блок|не ответили {0} блока|не ответили {0} блоков'],
    refused: ['{0} unit refused|{0} units refused', 'отказал {0} блок|отказали {0} блока|отказали {0} блоков'],
    thereThen: ['{0} there at the read|{0} there at the read', '{0} была при чтении|{0} были при чтении|{0} были при чтении'],
    noneFoundThen: ['{0} unit answered and had nothing stored.|{0} units answered and had nothing stored.', 'Ответил {0} блок, записей в нём не было.|Ответили {0} блока, записей в них не было.|Ответили {0} блоков, записей в них не было.'],
    noneFound: ['{0} unit answered and has nothing stored.|{0} units answered and have nothing stored.', 'Ответил {0} блок, записей в нём нет.|Ответили {0} блока, записей в них нет.|Ответили {0} блоков, записей в них нет.'],
};
const MONTHS = ['Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec'.split(','), 'янв,фев,мар,апр,мая,июн,июл,авг,сен,окт,ноя,дек'.split(',')];

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** 'ru' or 'en'. */
function lang() {
    const l = i18n && typeof i18n.getLanguage === 'function' ? i18n.getLanguage() : 'en';
    return /^ru/i.test(String(l)) ? 'ru' : 'en';
}
const at = () => (lang() === 'ru' ? 1 : 0);
const fill = (s, args) => s.replace(/\{(\d)\}/g, (m, i) => (args[i] === undefined ? '' : String(args[i])));

function L(name) {
    if (!has(W, name)) throw new Error('text.js has no "' + name + '"');
    return fill(W[name][at()], Array.prototype.slice.call(arguments, 1));
}
function N(name, n) {
    if (!has(P, name)) throw new Error('text.js has no number "' + name + '"');
    const forms = P[name][at()].split('|'), a = Math.abs(n) % 100, b = a % 10;
    const i = at() === 0 ? (n === 1 ? 0 : 1) : a >= 11 && a <= 14 ? 2 : b === 1 ? 0 : b >= 2 && b <= 4 ? 1 : 2;
    return fill(forms[i], [n]);
}

/**
 * ms as the driver reads it: "today at 22:10", "25 Dec at 22:10". offset: minutes east of UTC that the car's cluster
 * shows (car_clock.js), or null: nothing known, then in UTC and said so.
 */
function when(ms, now, offset) {
    const shift = (offset === null ? 0 : offset) * 60000, d = new Date(ms + shift), t = new Date(now + shift), two = (x) => String(x).padStart(2, '0');
    const hm = two(d.getUTCHours()) + ':' + two(d.getUTCMinutes());
    const day = d.getUTCDate() + ' ' + MONTHS[at()][d.getUTCMonth()];
    const s = d.toISOString().slice(0, 10) === t.toISOString().slice(0, 10) ? L('today', hm) : L('dayAt', day, hm);
    return offset === null ? L('utc', s) : s;
}

/** Why a unit's entries are still there (outcome.js kept). */
function keptWhy(k) {
    if (k.why === 'silent') return L('whySilent');
    if (k.why === 'not_tried') return L('whyNotTried');
    if (k.why === 'unseen') return L('whyUnseen');
    if (k.why === 'gone_anyway') return L('whyGone');
    if ([0x22, 0x7E, 0x7F].indexOf(k.nrc) >= 0) return L('whyConditions');
    if (k.nrc === 0x21) return L('whyBusy');
    if (k.nrc === 0x33) return L('whyLocked');
    if ([0x11, 0x12, 0x13, 0x31].indexOf(k.nrc) >= 0) return L('whyNever');
    return L('whyRefused', k.nrc === null || k.nrc === undefined ? '?' : k.nrc.toString(16).toUpperCase());
}

module.exports = { L, N, lang, when, keptWhy, WORDS: W, NUMBERS: P };
