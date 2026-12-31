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
    read: ['Check', 'Проверить'],
    readAgain: ['Check again', 'Проверить снова'],
    reading: ['Checking…', 'Проверяю…'],
    notMoving: ['Not while driving', 'На ходу не читаю'],
    clearAll: ['Erase old entries', 'Стереть старые записи'],
    clearEvery: ['Erase all entries', 'Стереть все записи'],
    more: ['More', 'Ещё'],
    history: ['History', 'История'],
    settings: ['Settings', 'Настройки'],
    readAt: ['Checked {0}', 'Проверено {0}'],
    today: ['today at {0}', 'сегодня в {0}'],
    dayAt: ['{0} at {1}', '{0} в {1}'],
    utc: ['{0} UTC', '{0} UTC'],
    oldList: ['This is from {0}.', 'Так было {0}.'],
    noFaults: ['No defects now', 'Сейчас неисправностей нет'],
    noFaultsThen: ['There were no defects', 'Неисправностей не было'],
    unknownNow: ['What is there now is not known.', 'Что сейчас, неизвестно.'],
    notAll: ['Not everything was read', 'Проверено не всё'],
    noneSeen: ['No defects seen now', 'Сейчас неисправностей не видно'],
    noneSeenThen: ['No defects were seen', 'Неисправностей не было видно'],
    erased: ['Erased, nothing stored so far', 'Стёрто, новых записей пока нет'],
    erasedThen: ['Nothing was stored after the clear', 'После стирания записей не было'],
    // what the answer does not know yet
    openLine: ['The units have not checked these again yet: {0}', 'Блоки ещё не проверили заново: {0}'],
    openLineThen: ['The units had not checked these again yet: {0}', 'Блоки тогда ещё не проверили заново: {0}'],
    passingLine: ['Were there after the ignition was switched on, and went: {0}', 'Были после включения зажигания и пропали: {0}'],
    erasedLine: ['Erased a short time ago: the units may not have checked everything again.', 'Стёрто недавно: блоки могли ещё не всё проверить заново.'],
    erasedNote: ['The units may not have checked everything again: check once more after a drive.', 'Блоки могли ещё не всё проверить заново: проверь снова после поездки.'],
    unread: ['Not read: {0}. What they have stored is not known.', 'Не прочитаны: {0}. Что в них, неизвестно.'],
    unreadOne: ['Not read: {0}. What it has stored is not known.', 'Не прочитан: {0}. Что в нём, неизвестно.'],
    sleepNote: ['The ignition was off, so part of the units slept. Switch it on: Start without the brake; if that is not enough, three times quickly. Then check again.', 'Зажигание было выключено, и часть блоков спала. Включи его: «Старт» без тормоза, а если мало, три раза быстро. Потом проверь снова.'],
    stateNote: ['The car did not say whether the ignition was on. With it off part of the units sleep.', 'Машина не сказала, было ли включено зажигание. Без него часть блоков спит.'],
    wasOff: ['The ignition was off', 'Зажигание было выключено'],
    wasOffNote: ['Part of the units slept. Start without the brake, or three times quickly; then check again.', 'Часть блоков спала. «Старт» без тормоза или три раза быстро, потом проверь снова.'],
    unitOf: ['Unit {0}', 'Блок {0}'],
    maybe: ['Probably: {0}', 'Предположительно: {0}'],
    // why an entry has no words (handoff.js why()): in a list, and more of it on the entry's page
    // an entry that only BMW's title is known of, or nothing: what is certain, in a sentence, and BMW's words as BMW's
    isNow: ['{0}: a defect', '{0}: есть неисправность'],
    isWas: ['{0}: there was a defect', '{0}: была неисправность'],
    isNowThen: ['{0}: a defect at the check', '{0}: при проверке была неисправность'],
    ofUnit: ['{0}: {1}', '{0}: {1}'],
    lostNow: ['{0}: no contact with another unit', '{0}: пропала связь с другим блоком'],
    lostWas: ['{0}: contact with another unit was lost', '{0}: пропадала связь с другим блоком'],
    lostNowThen: ['{0}: no contact with another unit at the check', '{0}: при проверке не было связи с другим блоком'],
    bmwSays: ['BMW: "{0}"', 'BMW: «{0}»'],
    bmwOther: ['BMW, of another unit: "{0}"', 'BMW о другом блоке: «{0}»'],
    onlyTitle: ['Only this title of BMW\'s is known. It does not name the cause.', 'Известно только это название BMW. Причину оно не называет.'],
    drive: ['If a red lamp is on, stop. The code does not tell whether it is safe to drive.', 'Если на приборах горит красная лампа, остановись. Можно ли ехать, по коду не узнать.'],
    noText_wait: ['The explanation comes when the car has internet', 'Расшифровка придёт, когда у машины будет интернет'],
    noText_late: ['The server has not explained it yet, I will ask again', 'Сервер пока не дал расшифровку, спрошу ещё раз'],
    noText_refused: ['The server did not take this list', 'Сервер не принял этот список'],
    noText_soon: ['The server is looking for what this means', 'Сервер ищет, что это значит'],
    noText_held: ['The explanation comes later', 'Расшифровка придёт позже'],
    noText_off: ['No explanation: no server is linked', 'Расшифровки нет: сервер не привязан'],
    noText_nobody: ['No explanation: Cat Clusters brings them', 'Расшифровки нет: их приносит Cat Clusters'],
    noText_bmw: ['BMW does not know this code either', 'Этого кода нет и у BMW'],
    noText_many: ['BMW describes this code in several ways', 'У BMW для этого кода несколько описаний'],
    noText_server: ['Your server does not know this code', 'Твой сервер не знает этого кода'],
    noText_example: ['There is no explanation for this one', 'Для этой записи расшифровки нет'],
    more_wait: ['It appears here by itself.', 'Появится здесь сама.'],
    more_late: ['It appears here by itself.', 'Появится здесь сама.'],
    more_refused: ['Check again, and I will ask it once more. A workshop can look the code up too.', 'Проверь снова, и я спрошу его ещё раз. А мастер найдёт по коду.'],
    more_soon: ['It appears here by itself.', 'Появится здесь само.'],
    more_held: ['The server gives them out in portions.', 'Сервер отдаёт их частями.'],
    more_off: ['Link it in Cat Clusters: «More», «Server». Until then a workshop can look the code up.', 'Привяжи его в Cat Clusters: «Ещё», «Сервер». А пока мастер найдёт по коду.'],
    more_nobody: ['Install it or bring it up to date, and link your server there.', 'Поставь его или обнови и привяжи там свой сервер.'],
    more_bmw: ['A workshop can look at the unit itself.', 'Мастер посмотрит сам блок.'],
    more_many: ['Which one fits is not known. A workshop can look the code up.', 'Какое верно, неизвестно. Мастер разберётся по коду.'],
    more_server: ['A workshop can look the code up.', 'Мастер найдёт по коду.'],
    more_example: ['A workshop can look the code up.', 'Мастер найдёт по коду.'],
    now: ['there now', 'есть сейчас'],
    was: ['was, not now', 'была, сейчас нет'],
    nowLamp: ['there now · lamp', 'есть сейчас · лампа'],
    asks: ['asks for a lamp', 'просит лампу'],
    open: ['not checked yet', 'ещё не проверена'],
    seen: ['seen once', 'замечена раз'],
    // the same in a list that is of before
    nowThen: ['there at the read', 'была при чтении'],
    wasThen: ['was there before', 'была раньше'],
    nowLampThen: ['at the read · lamp', 'при чтении · лампа'],
    asksThen: ['asked for a lamp', 'просила лампу'],
    openThen: ['not checked then', 'не проверялась'],
    seenThen: ['seen once', 'замечена раз'],
    past: ['Before: {0}, not there now', 'Было раньше: {0}, сейчас нет'],
    pastThen: ['Before: {0}, not there at the check', 'Было раньше: {0}, при проверке нет'],
    pastOpen: ['Before: {0}', 'Было раньше: {0}'],
    pastTitle: ['Before', 'Было раньше'],
    pastHint: ['Not there now. It is a memory of what was.', 'Сейчас этого нет. Это память о том, что было.'],
    pastHintThen: ['Not there at the check. It is a memory of what was.', 'При проверке этого не было. Это память о том, что было.'],
    pastHintOpen: ['It is a memory of what was. The units have not checked all of it again yet.', 'Это память о том, что было. Блоки ещё не всё проверили заново.'],
    lostNote: ['This happens after the cluster restarts or with a flat battery.', 'Так бывает после перезапуска приборки или разряженного аккумулятора.'],
    lostTitle: ['Units lost contact', 'Блоки теряли связь'],
    master: ['For the workshop', 'Для мастера'],
    masterHide: ['Hide the numbers', 'Убрать числа'],
    masterNote: ['The whole list, with codes and units', 'Весь список с кодами и блоками'],
    historyNote: ['The last 20 checks and clears', 'Последние 20 проверок и стираний'],
    settingsNote: ['Language, old entries, an example', 'Язык, старые записи, пример'],
    // instead of the list
    ignition: ['Switch the ignition on', 'Включи зажигание'],
    ignitionNote: ['The car\'s units are silent. Press Start without the brake pedal and wait a few seconds. If that is not enough, press it three times quickly, again without the brake.', 'Блоки машины молчат. Нажми «Старт» без тормоза и подожди пару секунд. Если не помогло, нажми его три раза быстро, тоже без тормоза.'],
    ignitionShort: ['Start without the brake; if that is not enough, three times quickly. Then check.', '«Старт» без тормоза; если мало, три раза быстро. Потом проверь.'],
    speedNote: ['The car does not say yet whether it stands or drives. Press Start without the brake; if that is not enough, three times quickly.', 'Машина ещё не говорит, стоит она или едет. Нажми «Старт» без тормоза; если мало, три раза быстро.'],
    movingNote: ['I read when the car stands.', 'Прочитаю, когда машина остановится.'],
    movingShort: ['Stop first, then read.', 'Остановись, потом проверь снова.'],
    noLink: ['No link to the units', 'Нет связи с блоками'],
    noLinkNote: ['The head unit does not let the request through. Try again in a minute.', 'Головное устройство не пропускает запрос. Попробуй ещё раз через минуту.'],
    noLinkShort: ['Try again in a minute.', 'Попробуй ещё раз через минуту.'],
    broke: ['The read broke off', 'Чтение прервалось'],
    brokeNote: ['Press "{0}".', 'Нажми «{0}».'],
    asleep: ['The car goes to sleep', 'Машина засыпает'],
    asleepNote: ['I leave it alone. Switch the ignition on and check again.', 'Не мешаю ей. Включи зажигание и проверь снова.'],
    waiting: ['One moment', 'Секунду'],
    waitingNote: ['Asking the car whether it stands.', 'Спрашиваю машину, стоит ли она.'],
    showExample: ['Show an example', 'Показать пример'],
    endExample: ['End the example', 'Закончить пример'],
    exampleNote: ['These are made-up defects, not your car\'s. Nothing is sent to the car.', 'Это выдуманные неисправности, не твоей машины. Машине ничего не отправляется.'],
    pageOf: ['Page {0} of {1}', 'Страница {0} из {1}'],
    touchHint: ['Here only the list: clearing needs the touch page.', 'Здесь только список: чтобы стирать, нужна страница с касанием.'],
    // one entry
    whatNow: ['It is there right now.', 'Есть прямо сейчас.'],
    whatWas: ['It was there before, right now it is not.', 'Была раньше, сейчас её нет.'],
    whatSeen: ['It was seen once and is not confirmed. Right now it is not there.', 'Замечена один раз и не подтвердилась. Сейчас её нет.'],
    whatNowThen: ['It was there at the check, {0}. Whether it is there now is not known.', 'Была при проверке, {0}. Есть ли она сейчас, неизвестно.'],
    whatWasThen: ['It was there before. At the check, {0}, it was not.', 'Была раньше. При проверке, {0}, её не было.'],
    whatSeenThen: ['At the check, {0}: seen once and not confirmed.', 'При проверке, {0}: замечена один раз, не подтверждена.'],
    whatOpen: ['It was there before. The unit has not checked yet whether it is there now.', 'Была раньше. Есть ли она сейчас, блок ещё не проверил.'],
    whatOpenThen: ['It was there before. At the check, {0}, the unit had not looked for it again yet.', 'Была раньше. При проверке, {0}, блок её ещё не проверил заново.'],
    since: ['This app has seen it since {0}.', 'Прилага видит её с {0}.'],
    lamp: ['The unit asks for a warning lamp.', 'Блок просит зажечь лампу на приборах.'],
    lampThen: ['The unit asked for a warning lamp.', 'Блок просил зажечь лампу на приборах.'],
    guess: ['This is a guess: we found only one source.', 'Это предположение: источник нашёлся только один.'],
    guessOther: ['BMW says this of the same code in another unit. Here it may mean something else.', 'Так BMW описывает этот код у другого блока. Здесь он может значить другое.'],
    guessClaude: ['Claude found this on the web. It is not confirmed.', 'Это нашёл Claude в интернете. Точно не подтверждено.'],
    fromServer: ['The text came from your server.', 'Текст прислал твой сервер.'],
    careSoon: ['Better show it to a workshop soon.', 'Лучше скорее показать мастеру.'],
    careShow: ['Show it at your next workshop visit.', 'Покажи мастеру, когда будешь в сервисе.'],
    careAsk: ['Show it to a workshop.', 'Покажи мастеру.'],
    unitKept: ['WHAT THE UNIT KEPT', 'ЧТО ЗАПОМНИЛ БЛОК'],
    asking: ['Asking the unit…', 'Спрашиваю блок…'],
    askingAll: ['Asking the units…', 'Спрашиваю блоки…'],
    unitQuiet: ['The unit did not answer.', 'Блок не ответил.'],
    unitNothing: ['Nothing more about this.', 'Больше ничего об этом.'],
    unitLater: ['I ask the unit when the car stands and the ignition is on.', 'Спрошу блок, когда машина стоит и зажигание включено.'],
    bitDrive: ['Noticed since the ignition was switched on.', 'Замечена после включения зажигания.'],
    bitSince: ['Noticed at least once since the last clear.', 'Была хотя бы раз после прошлого стирания.'],
    bitUntested: ['Not checked again since the last clear.', 'После прошлого стирания ещё не проверялась.'],
    counters: ['Counters', 'Счётчики'],
    record: ['Snapshot', 'Снимок'],
    forWorkshop: ['The unit\'s own numbers, for a workshop.', 'Числа самого блока, для мастера.'],
    clearUnit: ['Erase in this unit', 'Стереть в этом блоке'],
    // the confirmation
    askAll: ['Erase the entries of every unit?', 'Стереть записи во всех блоках?'],
    askUnit: ['Erase the entries of this unit?', 'Стереть записи в этом блоке?'],
    everyUnit: ['This goes to every unit, also airbags and brakes.', 'Сотрётся во всех блоках, у подушек и тормозов тоже.'],
    unreadToo: ['Not read: {0}. Their entries are not saved, and the clear goes to them too.', 'Не прочитаны: {0}. Их записи не сохранены, а стирание получат и они.'],
    unreadTooOne: ['Not read: {0}. Its entries are not saved, and the clear goes to it too.', 'Не прочитан: {0}. Его записи не сохранены, а стирание получит и он.'],
    saved: ['The list is saved, you can look at it later.', 'Список сохранён, его можно будет посмотреть.'],
    noCure: ['It does not repair the cause: if the defect is there, the fault comes back.', 'Причину это не чинит: если неисправность есть, ошибка вернётся.'],
    notBeforeService: ['Better not before a workshop visit: they need these entries.', 'Перед сервисом лучше не стирать: мастеру нужны эти записи.'],
    notBeforeTest: ['Nor before an inspection: the car needs time to check its exhaust again.', 'Перед техосмотром тоже: машине нужно время, чтобы заново проверить выхлоп.'],
    danger: ['There is an active fault of {0}. Show it to a workshop first.', 'Есть действующая ошибка {0}. Сначала покажи мастеру.'],
    dangerThen: ['At the read there was an active fault of {0}. Show it to a workshop first.', 'При чтении была действующая ошибка {0}. Сначала покажи мастеру.'],
    ofAirbags: ['the airbags', 'подушек'], ofBrakes: ['the brakes', 'тормозов'], ofSteering: ['the steering', 'руля'],
    and: ['{0} and {1}', '{0} и {1}'],
    hold: ['Erase: hold for 2 seconds', 'Стереть: держи 2 секунды'],
    holding: ['Hold…', 'Держи…'],
    letGo: ['Let go, and I erase', 'Отпусти, и сотру'],
    pressAgain: ['Press once more to erase', 'Нажми ещё раз, и сотру'],
    tapHint: ['Do not tap, hold it.', 'Не нажать, а подержать.'],
    keep: ['Do not erase', 'Не стирать'],
    preparing: ['Checking once more first…', 'Сначала проверю заново…'],
    // while it clears
    clearing: ['Erasing', 'Стираю'],
    toAll: ['Asked every unit at once.', 'Попросил все блоки сразу.'],
    toUnit: ['Now on its own: {0}.', 'Теперь отдельно: {0}.'],
    confirmed: ['{0} of {1} confirmed', 'подтверждено {0} из {1}'],
    leaveOn: ['Leave the ignition on and do not drive off.', 'Не выключай зажигание и не трогайся.'],
    stop: ['Stop', 'Остановить'],
    stopping: ['Stopping…', 'Останавливаю…'],
    checking: ['Checking: reading again', 'Проверяю: читаю заново'],
    // the result
    done: ['Done', 'Готово'],
    freshTitle: ['Something new', 'Есть новое'],
    halted: ['Stopped', 'Остановлено'],
    notChecked: ['Not checked', 'Не проверено'],
    nothingDone: ['Nothing erased', 'Не стёрлось'],
    gone: ['Erased', 'Стёрто'],
    fresh: ['New', 'Новое'],
    cameBack: ['Came back at once', 'Вернулось сразу'],
    kept: ['Not erased', 'Не стёрлось'],
    goneNote: ['The unit confirmed it, and the new list does not have them.', 'Блок подтвердил, и в новом списке их нет.'],
    backNote: ['The defect is there now: show it to a workshop.', 'Неисправность есть сейчас: покажи мастеру.'],
    backWas: ['written again, not there now', 'записана снова, сейчас её нет'],
    backWasNote: ['They were written down again, but the defect is not there now.', 'Записаны снова, но сейчас неисправности нет.'],
    backOpen: ['written again, not checked yet', 'записана снова, ещё не проверена'],
    backOpenThen: ['written again, not checked then', 'записана снова, тогда не проверялась'],
    backOpenNote: ['They were written down again. Whether the defect is there now is not known yet.', 'Записаны снова. Есть ли неисправность сейчас, ещё неизвестно.'],
    backSomeNote: ['There now: {0}. Show it to a workshop.', 'Есть сейчас: {0}. Покажи мастеру.'],
    // the same of a clear that is of before
    backNoteThen: ['The defect was there at the check: show it to a workshop.', 'При проверке неисправность была: покажи мастеру.'],
    backWasThen: ['written again, not there at the check', 'записана снова, при проверке её не было'],
    backWasNoteThen: ['They were written down again, but the defect was not there at the check.', 'Записаны снова, но при проверке неисправности не было.'],
    backSomeNoteThen: ['There at the check: {0}. Show it to a workshop.', 'При проверке были: {0}. Покажи мастеру.'],
    keptNote: ['These entries are still in the car.', 'Эти записи остались в машине.'],
    unsure: ['Not confirmed', 'Не подтверждено'],
    unsureNote: ['Whether anything is left there is not known. Check again later.', 'Осталось ли там что-то, неизвестно. Проверь ещё раз позже.'],
    unchecked: ['I could not read again to check. Press "Check again" on the list.', 'Проверить не вышло. Нажми «Проверить снова» в списке.'],
    unreadCleared: ['Also cleared, though not read before: {0}', 'Стёрто и у тех, кого не прочитал: {0}'],
    unreadClearedNote: ['What they had stored is not in the history.', 'Их записей в истории нет.'],
    stuck: ['May still be in service mode: {0}', 'Мог остаться в сервисном режиме: {0}'],
    stuckMaybe: ['A unit may still be in service mode', 'Блок мог остаться в сервисном режиме'],
    stuckNote: ['Switch the ignition off and on.', 'Выключи и снова включи зажигание.'],
    cutOff: ['The clear broke off', 'Стирание прервалось'],
    cutOffNote: ['What was cleared is not known. The list before it is in the history.', 'Что успело стереться, неизвестно. Список до него есть в истории.'],
    toList: ['To the list', 'К списку'],
    andMore: ['and {0} more', 'и ещё {0}'],
    whySilent: ['did not answer', 'не ответил'],
    whyNotTried: ['was not asked', 'его не спрашивал'],
    whyUnseen: ['confirmed, but did not answer the check', 'подтвердил, но на проверку не ответил'],
    whyGone: ['did not confirm, but the entries are gone', 'не подтвердил, но записей больше нет'],
    whyConditions: ['refused: not possible in this state', 'отказал: сейчас не те условия'],
    whyBusy: ['refused: was busy', 'отказал: был занят'],
    whyLocked: ['refused: only a workshop can', 'отказал: это может только сервис'],
    whyNever: ['refused: cannot be erased this way', 'отказал: так он не стирается'],
    whyRefused: ['refused (reason {0})', 'отказал (причина {0})'],
    // the history
    historyHint: ['The last 20 checks and clears.', 'Последние 20 проверок и стираний.'],
    historyEmpty: ['Nothing yet', 'Пока пусто'],
    hRead: ['Check', 'Проверка'],
    hBefore: ['List before a clear', 'Список перед стиранием'],
    hClear: ['Erased: every unit', 'Стирание: все блоки'],
    hClearUnit: ['Erased: {0}', 'Стирание: {0}'],
    hSums: ['cleared {0} · came back {1} · not cleared {2}', 'стёрто {0} · вернулось {1} · осталось {2}'],
    hFresh: ['new {0}', 'новых {0}'],
    hUnsure: ['not confirmed {0}', 'не подтверждено {0}'],
    hStopped: ['stopped', 'остановлен'],
    // the settings
    oldToo: ['Show old ones too', 'Показывать и старые'],
    oldTooNote: ['Also what a unit noticed since the last clear but no longer counts as a fault. The next check shows them.', 'И то, что блок замечал после прошлого стирания, но уже не считает ошибкой. Появятся при следующей проверке.'],
    language: ['Language', 'Язык'],
    langAuto: ['As in iDrive', 'Как в iDrive'],
    version: ['Version {0}', 'Версия {0}'],
    knows: ['Explanations: {0} of our own, {1} from your server', 'Расшифровки: своих {0}, с твоего сервера {1}'],
    // why something cannot be cleared (clear.js REASONS) and why a clear was stopped
    no_page: ['The page was closed.', 'Страница была закрыта.'],
    no_stopped: ['You stopped it.', 'Ты сам остановил.'],
    no_no_read: ['It has to be checked again first: with the ignition on.', 'Сначала проверь заново, с включённым зажиганием.'],
    no_read_old: ['The list has got old. Check again.', 'Список устарел. Проверь заново.'],
    no_not_saved: ['The list could not be saved, and without that I do not clear.', 'Список не сохранился, а без этого не стираю.'],
    no_nothing: ['There is nothing to clear here.', 'Здесь нечего стирать.'],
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
    no_unsure: ['The head unit did not say whether the clear went out.', 'Головное устройство не сказало, ушла ли команда.'],
};

/** By number: English 'one|many', Russian 'one|few|many'. */
const P = {
    faults: ['{0} entry|{0} entries', '{0} запись|{0} записи|{0} записей'],
    nowFaults: ['{0} defect now|{0} defects now', 'Есть {0} неисправность сейчас|Есть {0} неисправности сейчас|Есть {0} неисправностей сейчас'],
    askUnits: ['A unit asks for a warning lamp|{0} units ask for a warning lamp', '{0} блок просит зажечь лампу на приборах|{0} блока просят зажечь лампу на приборах|{0} блоков просят зажечь лампу на приборах'],
    askUnitsThen: ['A unit asked for a warning lamp|{0} units asked for a warning lamp', '{0} блок просил зажечь лампу на приборах|{0} блока просили зажечь лампу на приборах|{0} блоков просили зажечь лампу на приборах'],
    // several of one unit that nobody has words for: one card
    manyNow: ['{0} defect|{0} defects', '{0} неисправность|{0} неисправности|{0} неисправностей'],
    manyNowThen: ['{0} defect at the check|{0} defects at the check', 'при проверке {0} неисправность|при проверке {0} неисправности|при проверке {0} неисправностей'],
    manyWas: ['there was {0} defect|there were {0} defects', 'была {0} неисправность|было {0} неисправности|было {0} неисправностей'],
    // on the question
    liveToo: ['Of them {0} is there right now and goes too|Of them {0} are there right now and go too', 'Из них {0} есть прямо сейчас, сотрётся и она|Из них {0} есть прямо сейчас, сотрутся и они|Из них {0} есть прямо сейчас, сотрутся и они'],
    liveTooThen: ['Of them {0} was there at the check and goes too|Of them {0} were there at the check and go too', 'Из них {0} была при проверке, сотрётся и она|Из них {0} были при проверке, сотрутся и они|Из них {0} было при проверке, сотрутся и они'],
    nowFaultsThen: ['{0} defect at the check|{0} defects at the check', 'При проверке была {0} неисправность|При проверке были {0} неисправности|При проверке было {0} неисправностей'],
    lostUnits: ['{0} unit lost contact|{0} units lost contact', '{0} блок терял связь|{0} блока теряли связь|{0} блоков теряли связь'],
    inUnits: ['in {0} unit|in {0} units', 'в {0} блоке|в {0} блоках|в {0} блоках'],
    units: ['{0} unit|{0} units', '{0} блок|{0} блока|{0} блоков'],
    heard: ['{0} unit answered|{0} units answered', 'ответил {0} блок|ответили {0} блока|ответили {0} блоков'],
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
