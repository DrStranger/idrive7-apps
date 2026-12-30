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
    'Units and the badge': 'Единицы и шильдик', 'The rest of the settings': 'Остальные настройки', 'They open on the former page for now': 'Пока открываются на прежней странице',
    // where a thing shows
    'Dials and HUD': 'Приборы и HUD', 'Only the dials': 'Только приборы', 'Only the HUD': 'Только HUD', 'Nowhere': 'Нигде',
    'dials and HUD': 'приборы и HUD', 'the dials': 'приборы', 'is off': 'выключена', 'are off': 'выключены', 'no link': 'нет связи',
    'The phone\'s map on both displays': 'Карта с телефона на обоих экранах', 'The HUD keeps its layout': 'На HUD останется раскладка', 'The themes go without a map': 'На приборах темы без карты', 'The map is on the phone only': 'Карта только на телефоне',
    'The sign and the metres on both displays': 'Знак и метры на обоих экранах', 'Nothing will show on the HUD': 'На HUD ничего не появится', 'Nothing will show on the dials': 'На приборах ничего не появится', 'No warning of cameras': 'О камерах не предупреждать',
    'No map from the phone': 'Нет карты телефона', 'The dials and the HUD work without it': 'Приборы и HUD работают без неё', 'Not back by itself? Connect the phone again': 'Не вернулась сама? Переподключите телефон', '{0} m': '{0} м',
    // the line of state
    'The phone\'s map is gone': 'Пропала карта телефона', 'Bring it back': 'Вернуть карту', 'Something is wrong': 'Есть неполадка', 'A question for you': 'Есть вопрос', 'The app was updated': 'Приложение обновлено',
    'A demo is running': 'Идёт показ', 'One moment': 'Подождите немного', 'All but the map works': 'Работает всё, кроме карты', 'BMW\'s warnings are off': 'Предупреждения BMW выключены', 'Press to open': 'Нажмите, чтобы открыть',
    // the themes, the drive modes
    'By drive mode': 'По режимам езды', 'one theme for all': 'одна тема на все', '{0} everywhere': 'везде {0}', 'different ones': 'разные', '{0} in all': 'всего {0}', 'changes it for {0}': 'меняется для {0}',
    'the drive mode is not known yet': 'режим езды ещё не известен', 'Theme for {0}': 'Тема для {0}', 'Set for {0}': 'Стоит для {0}', 'Press to set it': 'Нажмите, чтобы поставить', 'Press: its trial comes first': 'Нажмите: сначала проба',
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
};
Object.keys(RU).forEach((k) => { if (!Object.prototype.hasOwnProperty.call(PT.RU, k)) PT.RU[k] = RU[k]; });

/** The cluster's themes as the list has them, each with its line; a theme not named here comes after them. */
const THEMES = [
    ['track', 'Tyres, temperatures and the map'], ['bigmap', 'The map over the whole display, scales at its sides'], ['stockmap', 'BMW\'s dials, the map between'], ['off', 'BMW\'s own dials, nothing changed'],
    ['sport', 'Speed and revs at the sides'], ['m', 'The revs as two arcs'], ['mview', 'Round dials, music between'], ['gt3', 'Racing: a big gear'], ['vector', 'Speed, sensors and music'], ['minimal', 'Only what matters'],
    ['cruise', 'Calm: the trip and the fuel'], ['ribbon', 'A thin line of revs'], ['rally', 'An arc of revs and the G-forces'], ['drag', 'The acceleration timer'], ['retro80s', 'Digits of the eighties'], ['dyno', 'All the sensors at once'],
];

module.exports = { RU, THEMES };
