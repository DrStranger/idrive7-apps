'use strict';
/**
 * help.js - where the owner reads how to mend something on the server. A page and a message say what happened and what is safe; the place on the disk, the name of a
 * setting and the command stand in server/README.md and nowhere else, and the words here name its part. (tools/ui_check.js looks that no text of ours has a path, a
 * setting or a command in it, and that README has every part named.)
 */
const PARTS = Object.freeze({
    rights: 'Нет доступа к файлам', broken: 'Повреждённый файл', room: 'Мало места', silent: 'Часть сервера не отвечает', journal: 'Журнал сервера', token: 'Токен Telegram',
    telegram: 'Telegram по шагам', claude: 'Чеки по фото: ключ Claude по шагам', bmw: 'Данные BMW', cams: 'Камеры', password: 'Пароль', pair: 'Подключение машин выключено'
});
const HELP = {};
Object.keys(PARTS).forEach((k) => { HELP[k] = 'Как исправить: README, раздел «' + PARTS[k] + '».'; });

module.exports = { HELP: Object.freeze(HELP), PARTS };
