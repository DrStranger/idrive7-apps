'use strict';
/**
 * simple_text.js - the words of the simple page (page_simple.js, 0.47.0): the Russian of its English keys, put into page_text.js's own table (L()
 * finds them as any other), and the order and the lines of the cluster's themes. A file of its own, so the big table stays as it is.
 * Plain Node 8 (the car's 8.16.2).
 */
const PT = require('./page_text');

const RU = {
    // the main view
    'Dials': 'Приборы', 'Phone map': 'Карта', 'Speed cameras ahead': 'Камеры', 'Fine tuning': 'Тонкая настройка', 'As before': 'Как раньше', 'the former page': 'прежняя страница',
    'The former page': 'Прежняя страница', 'Nothing was taken away': 'Ничего не удалено', 'Every setting is in its place': 'Все настройки на своих местах',
    'The recorder and the server are there': 'Самописец и сервер пока там', 'The HUD\'s position is there too': 'Положение HUD тоже там', 'Back here: push left': 'Назад сюда: стрелка слева',
    'On the dials now': 'Сейчас на приборах', 'Now, in {0}': 'Сейчас, в режиме {0}', 'On the HUD now': 'Сейчас на HUD', 'So it is now': 'Сейчас так',
    'the phone\'s map': 'карта телефона', 'The phone\'s map': 'Карта телефона', 'Without the map the HUD shows {0}': 'Когда карты нет, на HUD {0}', 'the dials did not start': 'не запустились', 'the HUD did not start': 'не запустился',
    'Details: As before, More, About': 'Подробности: Как раньше, Ещё, О приложении',
    // where a thing shows
    'Dials and HUD': 'Приборы и HUD', 'Only the dials': 'Только приборы', 'Only the HUD': 'Только HUD', 'Nowhere': 'Нигде',
    'dials and HUD': 'приборы и HUD', 'the dials': 'приборы', 'is off': 'выключена', 'are off': 'выключены', 'no link': 'нет связи',
    'The phone\'s map on both displays': 'Карта с телефона на обоих экранах', 'The HUD keeps its layout': 'На HUD останется раскладка', 'The themes go without a map': 'На приборах темы без карты', 'The map is on the phone only': 'Карта только на телефоне', 'You chose both displays': 'Вы выбрали оба экрана',
    'The sign and the metres on both displays': 'Знак и метры на обоих экранах', 'Nothing will show on the HUD': 'На HUD ничего не появится', 'Nothing will show on the dials': 'На приборах ничего не появится', 'No warning of cameras': 'О камерах не предупреждать',
    'No map from the phone': 'Нет карты телефона', 'The dials and the HUD work without it': 'Приборы и HUD работают без неё', 'Not back by itself? Connect the phone again': 'Не вернулась сама? Переподключите телефон', '{0} m': '{0} м',
    // the line of state
    'The phone\'s map is gone': 'Пропала карта телефона', 'Bring it back': 'Вернуть карту', 'Something is wrong': 'Есть неполадка', 'A question for you': 'Есть вопрос', 'The app was updated': 'Приложение обновлено',
    'A demo is running': 'Идёт показ', 'One moment': 'Подождите немного', 'All but the map works': 'Работает всё, кроме карты', 'BMW\'s warnings are off': 'Предупреждения BMW выключены', 'Press to open': 'Нажмите, чтобы открыть',
    'A part of a trip is lost: press to read why': 'Часть поездки потеряна: нажмите, чтобы узнать почему', 'Not known who records the trips: press': 'Неизвестно, кто пишет поездки: нажмите',
    'Dials and HUD: words in Russian': 'Приборы и HUD: слова по-русски', 'Dials: words in Russian, HUD: in English': 'Приборы: слова по-русски, HUD: по-английски', 'Dials and HUD: words in English': 'Приборы и HUD: слова по-английски',
    'Words in English, some warnings in Russian': 'Слова по-английски, часть предупреждений по-русски', 'A trial is running': 'Идёт проба', 'Put Cluster renderer in from the Store': 'Нет Cluster renderer: поставьте его из Store', 'The HUD did not start: restart iDrive': 'HUD не запустился: перезапустите iDrive', 'The dials did not start: restart iDrive': 'Приборы не запустились: перезапустите iDrive',
    'The HUD has a fault: restart iDrive': 'На HUD ошибка: перезапустите iDrive', 'The dials have a fault: restart iDrive': 'На приборах ошибка: перезапустите iDrive', 'Some of the car\'s data is stuck: restart iDrive': 'Данные машины зависли: перезапустите iDrive',
    'The map does not answer yet': 'Карта пока не отвечает', 'No map in the app: update it in the Store': 'Карты нет в приложении: обновите его в Store', 'The map is not running yet': 'Карта ещё не запустилась', 'The cameras need the server: As before, More, Server': 'Нужна привязка: Как раньше, Ещё, Сервер',
    // what shows in place of the chosen thing
    'A trial of {0} runs now': 'Сейчас идёт проба: {0}', 'Not on the dials: they do not answer yet': 'Не показана: экран приборов не отвечает', 'Not on the HUD: it does not answer yet': 'Не показан: HUD не отвечает',
    'Did not open: BMW\'s own shows': 'Не открылась: показаны приборы BMW', 'Did not open: {0} shows instead': 'Не открылась: вместо неё {0}', 'The map is gone: BMW\'s own HUD shows': 'Карта пропала: сейчас HUD от BMW',
    'The dials have the screen now': 'Экран сейчас у приборов', 'The HUD has the screen now': 'Экран сейчас у HUD', 'Taken by {0}: it comes back by itself': 'Экран занят: {0}. Вернётся сам', 'The car is off: it comes back by itself': 'Машина выключена, вернётся само',
    'Waits for the phone\'s map: BMW\'s own shows': 'Ждёт карту телефона, пока приборы BMW', 'BMW\'s own dials show now': 'Сейчас показаны приборы BMW', '{0} shows now': 'Сейчас показана {0}', 'Waits for the car\'s screen': 'Ждёт экран машины',
    'The map did not take it: try in a minute': 'Карта не приняла выбор: попробуйте через минуту', 'Press: CarPlay starts anew': 'Нажмите: CarPlay перезапустится', 'And {0} more: press': 'И ещё {0}: нажмите',
    // the themes, the drive modes
    'By drive mode': 'По режимам езды', 'one theme for all': 'одна тема на все', '{0} everywhere': 'везде {0}', 'different ones': 'разные', '{0} in all': 'всего {0}', 'changes it for {0}': 'меняется для {0}',
    'Theme for {0}': 'Тема для {0}', 'Set for {0}': 'Стоит для {0}', 'Press to set it': 'Нажмите, чтобы поставить', 'Press: its trial comes first': 'Нажмите: сначала проба',
    'Taken off after a failure': 'Снята после сбоя', 'Its own theme for COMFORT, SPORT and ECO PRO': 'Своя тема для COMFORT, SPORT и ECO PRO',
    'A theme for each mode': 'Своя тема в каждом режиме', 'It changes by itself with the mode': 'Меняется сама вместе с режимом', 'One for all now: {0}': 'Сейчас одна на все: {0}', 'On now': 'Включено', 'Off now': 'Выключено',
    'The theme for {0}': 'Тема для режима {0}', 'Press to change it': 'Нажмите, чтобы сменить', 'Switch the top row on first': 'Сначала включите верхнюю строку',
    'Theme colour by mode': 'Цвет темы по режиму', 'SPORT is red, ECO PRO light blue': 'SPORT красный, ECO PRO голубой',
    'As from the factory': 'Как с завода', 'BMW\'s own dials, nothing changed': 'Приборы BMW без изменений', 'BMW\'s own HUD, nothing changed': 'HUD BMW без изменений', 'Your own dashboard': 'Ваша приборка',
    'Tyres, temperatures and the map': 'Шины, температуры и карта', 'The map over the whole display, scales at its sides': 'Карта на весь экран, шкалы по краям', 'BMW\'s dials, the map between': 'Приборы BMW, между ними карта',
    'Speed and revs at the sides': 'Скорость и обороты по краям', 'The revs as two arcs': 'Обороты двумя дугами', 'Round dials, music between': 'Круглые шкалы, музыка в середине', 'Racing: a big gear': 'Гоночная: крупная передача',
    'Speed, sensors and music': 'Скорость, датчики и музыка', 'Only what matters': 'Только главное', 'Calm: the trip and the fuel': 'Спокойная: поездка и расход', 'A thin line of revs': 'Тонкая лента оборотов',
    'An arc of revs and the G-forces': 'Дуга оборотов и перегрузки', 'The acceleration timer': 'Таймер разгона', 'Digits of the eighties': 'Цифры как в восьмидесятых', 'All the sensors at once': 'Все датчики сразу',
    'This version of Cluster renderer can\'t show it': 'Эта версия Cluster renderer её не покажет', 'Cluster renderer has not answered yet': 'Cluster renderer ещё не ответил',
    // «Что нового» (page_news.js)
    'a simple first page': 'простая первая страница', 'One list and one large picture: turn to look, press to set': 'Один список и одна большая картинка: поворот смотрит, нажатие ставит', 'The first page': 'Первая страница',
    'While all drive modes have one theme, a pick sets all of them': 'Пока во всех режимах одна тема, выбор ставит её во все', 'Different ones: only the mode the car is in': 'Темы разные: только в том режиме, в котором машина',
    'The former page is whole: the recorder, the server, the HUD\'s position': 'Прежняя страница цела: самописец, сервер, положение HUD', 'Your settings are as they were; the ones you changed are in one list': 'Ваши настройки на месте; те, что вы меняли, одним списком', 'Nothing to set up': 'Настраивать ничего не нужно',
    'The themes are switched off now. They will come on in every drive mode, not in {0} alone.': 'Темы сейчас выключены. Они включатся во всех режимах езды, не только в {0}.', 'The themes are switched off now. They will come on in every drive mode.': 'Темы сейчас выключены. Они включатся во всех режимах езды.',
    'Something has changed meanwhile, so once more.': 'Пока вы решали, кое-что изменилось. Спросим ещё раз.', 'For every drive mode.': 'Для всех режимов езды.', 'Set it': 'Поставить',
    'For {0} only: the other drive modes stay as they are.': 'Только для {0}: в других режимах всё останется как есть.',
    'Only until the drive mode is known: the drive modes stay as they are.': 'Только пока режим езды не известен: в самих режимах всё останется как есть.',
    'The themes are switched off now. They will come on, and in {0} BMW\'s own dials stay.': 'Темы сейчас выключены. Они включатся, а в {0} останутся приборы BMW.',
    'The HUD is switched off now. It will come on in every drive mode, not in {0} alone.': 'HUD сейчас выключен. Он включится во всех режимах езды, не только в {0}.', 'The HUD is switched off now. It will come on in every drive mode.': 'HUD сейчас выключен. Он включится во всех режимах езды.', 'Switch on': 'Включить',
    // the HUD
    'Turns': 'Повороты', 'The whole route': 'Весь маршрут', 'Before a turn': 'Перед поворотом', 'None': 'Нет', 'the map is there now, the layout waits': 'сейчас там карта, вид вернётся после неё',
    'Shows once the map is gone': 'Появится, когда карты не будет', 'Gear and clock': 'Передача и часы', 'Only what matters now': 'Только то, что важно сейчас', 'Revs, gear, boost': 'Обороты, передача, наддув',
    'Revs and the moment to shift': 'Обороты и момент переключения', 'Revs as a bar, and the mode': 'Обороты полосой и режим', 'Gear and G-forces': 'Передача и перегрузки', 'Boost and its peak': 'Наддув и его пик',
    'Range and average speed': 'Запас хода и средняя скорость', 'Whether the engine is warm': 'Прогрет ли мотор', 'Lamps and the gear': 'Лампы и передача', 'Sensors and music': 'Датчики и музыка',
    'Gear and revs': 'Передача и обороты', 'Green and amber digits': 'Зелёные и янтарные цифры',
    // the map, the cameras
    'Phone\'s map': 'Карта телефона', 'With a route': 'Когда есть маршрут', 'With BMW\'s own dials only, not in the themes': 'Только с приборами BMW, в темах её нет', 'Press: in the themes too': 'Нажмите, чтобы включить и в темах',
    'What is wrong with the map': 'Что с картой', 'Can\'t be changed now': 'Сейчас не изменить', 'This version of Maps on cluster can\'t do it': 'Эта версия «Карт на приборах» так не умеет',
    '15 seconds': '15 секунд', 'Push left: back to the list': 'Стрелка влево: назад к списку', 'Press the row on the left, then choose here': 'Нажмите строку слева, потом выберите здесь',
    // the finer settings
    'Badge on the dials': 'Шильдик на приборах', 'Another model': 'Другая модель', 'Holiday themes': 'Праздничные темы', 'Switched off': 'Выключены', 'By themselves, by the date': 'Сами, по датам', 'New Year': 'Новый год', 'Christmas': 'Рождество',
    'Thanksgiving Day': 'День благодарения', '4 July': '4 июля', 'Language': 'Язык', 'You changed': 'Вы меняли', 'you changed: {0}': 'вы меняли: {0}', 'The rest stands as it was': 'Остальное стоит, как было',
    'Now': 'Сейчас', 'As set at first': 'Изначально', 'You set this yourself': 'Вы поставили это сами', 'Press: the former page, where it is set': 'Нажмите: прежняя страница, где это меняется',
    '{0} Nm': '{0} Нм', '{0} kW': '{0} кВт', 'Temperature': 'Температура', 'Pressure': 'Давление', 'as the speed': 'как скорость',
    'Torque of the engine': 'Момент мотора', 'Engine power': 'Мощность мотора', 'Theme in {0}': 'Тема для {0}', 'HUD by drive mode': 'HUD по режимам езды', 'HUD colours': 'Цвета HUD', 'On the HUD: {0}': 'На HUD: {0}', 'Boost on the dials': 'Наддув на приборах',
    'Which and from how far: in Cat Link': 'Какие и за сколько метров: в Cat Link', 'Press: the former page, where it shows': 'Нажмите: прежняя страница, где это видно',
    'until the drive mode is known': 'пока режим езды не известен',
    'Cameras: fixed and zones': 'Камеры: обычные и зоны', 'Cameras: red light': 'Камеры: светофоры', 'Cameras: sections': 'Камеры: участки', 'Cameras: mobile': 'Камеры: мобильные',
    'Oil warning': 'Предупреждение: масло', 'Coolant warning': 'Предупреждение: ОЖ', 'Boost warning': 'Предупреждение: наддув', 'chosen by you': 'выбраны вами', 'from {0}': 'от {0}',
};
Object.keys(RU).forEach((k) => { if (!Object.prototype.hasOwnProperty.call(PT.RU, k)) PT.RU[k] = RU[k]; });

/** Lines of page_status.js, page_map.js and page_cams.js that name parts of ours or are too long for this page: [their key, what it says here]. */
const PLAIN = [
    ['Cluster renderer not found: install it from the Store and restart iDrive', 'Put Cluster renderer in from the Store'], ['HUD did not start: details in More › About', 'The HUD did not start: restart iDrive'], ['Cluster did not start: details in More › About', 'The dials did not start: restart iDrive'],
    ['Error on the HUD: details in More › About', 'The HUD has a fault: restart iDrive'], ['Error on the cluster: details in More › About', 'The dials have a fault: restart iDrive'], ['Part of the car\'s data is stuck: it comes back after an iDrive restart', 'Some of the car\'s data is stuck: restart iDrive'],
    ['A part of a trip is lost: More › Recorder', 'A part of a trip is lost: press to read why'], ['Not known who records: More › Server', 'Not known who records the trips: press'],
    ['no link to Maps on cluster', 'The map does not answer yet'], ['the map engine is not installed: update the app in the Store', 'No map in the app: update it in the Store'], ['not running', 'The map is not running yet'], ['on after pairing with the server', 'The cameras need the server: As before, More, Server'],
];
/** The cluster's themes as the list has them, each with its line; a theme not named here comes after them. */
const THEMES = [
    ['track', 'Tyres, temperatures and the map'], ['bigmap', 'The map over the whole display, scales at its sides'], ['stockmap', 'BMW\'s dials, the map between'], ['off', 'BMW\'s own dials, nothing changed'],
    ['sport', 'Speed and revs at the sides'], ['m', 'The revs as two arcs'], ['mview', 'Round dials, music between'], ['gt3', 'Racing: a big gear'], ['vector', 'Speed, sensors and music'], ['minimal', 'Only what matters'],
    ['cruise', 'Calm: the trip and the fuel'], ['ribbon', 'A thin line of revs'], ['rally', 'An arc of revs and the G-forces'], ['drag', 'The acceleration timer'], ['retro80s', 'Digits of the eighties'], ['dyno', 'All the sensors at once'],
];
/** The HUD's layouts the same way. */
const HUDS = [
    ['daily', 'Gear and clock'], ['auto', 'Only what matters now'], ['off', 'BMW\'s own HUD, nothing changed'], ['sport', 'Revs, gear, boost'], ['redline', 'Revs and the moment to shift'], ['mview', 'Revs as a bar, and the mode'],
    ['track', 'Gear and G-forces'], ['boost', 'Boost and its peak'], ['cruise', 'Range and average speed'], ['warmup', 'Whether the engine is warm'], ['shiftonly', 'Lamps and the gear'], ['vector', 'Sensors and music'], ['minimal', 'Gear and revs'], ['retro', 'Green and amber digits'],
];

module.exports = { RU, PLAIN, THEMES, HUDS };
