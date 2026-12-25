'use strict';
/**
 * fault_table.js - our own small table of what the entries of a BMW's fault memory mean (server/CARDATA.md "The saved faults"): the control
 * units by address, the codes that could be confirmed on public pages, and the families of codes. Our own words throughout; nothing is copied from BMW's
 * software or a paid list, the pages that a line was checked against stand beside it. Data only: lib/faults.js reads it.
 *
 *   UNITS     address (decimal, as BMW gives it: 24 is 0x18) -> { short: BMW's name, ru, src }. An address that means different units in different
 *             cars is left out: it is shown as «Блок 0x..»
 *   CODES     '<address>:<CODE>' -> { ru, care: null | 'show' | 'soon', sure: 'known' (two pages agree) | 'likely' (one; or the entry itself may well be
 *             false and nobody can tell from here how urgent it is), src }. Always with the unit:
 *             one code can mean different things in two units. row: the work of the table of the car's state (health_rows.js) that the entry asks for, where
 *             there is one: health.js and faults.js then say the same of it
 *   FAMILIES  in order, the first that fits wins: { id, units: [address] | null, match, ru }. A family says what kind of entry it is, NOT what it
 *             means: it is never shown as a meaning
 * care is our judgement, not a page's: 'soon' only where the pages' own conclusion bears it. A bulletin that calls an entry a false record is said in the words.
 */
const UNITS = Object.freeze({
    1: { short: 'ACSM', ru: 'Подушки и ремни безопасности', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer'] },
    6: { short: 'TRSVC/ICAM', ru: 'Камеры кругового обзора', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34'] },
    13: { short: 'HKFM', ru: 'Привод багажника', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34'] },
    16: { short: 'ZGW', ru: 'Центральный шлюз (связь между блоками)', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34'] },
    18: { short: 'DME', ru: 'Двигатель', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    19: { short: 'DME2', ru: 'Двигатель (второй блок)', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer'] },
    23: { short: 'EKP', ru: 'Топливный насос', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/strulock/m550-analyzer', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    24: { short: 'EGS', ru: 'Коробка передач', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    25: { short: 'LMV/VTG', ru: 'Полный привод (раздаточная коробка)', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    28: { short: 'ICM', ru: 'Управление шасси', src: ['https://github.com/packetpilot/bmw-f'] },
    33: { short: 'FRR/ACC', ru: 'Передний радар (круиз-контроль)', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer/pull/26', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    34: { short: 'SAS', ru: 'Помощники водителя', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34'] },
    41: { short: 'DSC', ru: 'Тормоза и стабилизация', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    44: { short: 'USS/PMA', ru: 'Парковочные датчики и помощник парковки', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer'] },
    48: { short: 'EPS', ru: 'Рулевое управление', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer'] },
    55: { short: 'AMP', ru: 'Усилитель звука', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    63: { short: 'ASD', ru: 'Звук мотора в салоне', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34'] },
    64: { short: 'BDC/FEM', ru: 'Электроника кузова', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer'] },
    67: { short: 'LHM/FLM', ru: 'Фара (один из двух блоков)', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34'] },
    68: { short: 'LHM/FLM', ru: 'Фара (один из двух блоков)', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34'] },
    86: { short: 'FZD', ru: 'Крыша (люк, свет, сигнализация)', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34'] },
    93: { short: 'KAFAS', ru: 'Камера за лобовым стеклом', src: ['https://github.com/packetpilot/bmw-f'] },
    94: { short: 'GWS', ru: 'Селектор коробки передач', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer/pull/26', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    96: { short: 'KOMBI', ru: 'Приборная панель', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    97: { short: 'ATM', ru: 'Связь и экстренный вызов', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34'] },
    99: { short: 'HU', ru: 'Мультимедиа (головное устройство)', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer'] },
    103: { short: 'ZBE', ru: 'Контроллер iDrive', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    109: { short: 'SMFA', ru: 'Сиденье водителя', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer/pull/26', 'https://github.com/packetpilot/bmw-f', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    110: { short: 'SMBF', ru: 'Сиденье пассажира', src: ['https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer/pull/26', 'https://github.com/packetpilot/bmw-f', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] },
    114: { short: 'REM', ru: 'Электроника задней части кузова', src: ['https://github.com/packetpilot/bmw-f'] },
    118: { short: 'VDP/VDC', ru: 'Подвеска', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer'] },
    120: { short: 'IHKA', ru: 'Климат', src: ['https://github.com/packetpilot/bmw-f', 'https://github.com/CalgonDD/Custom-ID6-Apps/issues/34', 'https://github.com/strulock/m550-analyzer', 'https://gist.github.com/MorGuux/1f93228d5dde65fc7f81d78ddf405f99'] }
});

const CODES = Object.freeze({
    '64:804070': { ru: 'Реле питания в заднем блоке предохранителей ответило не то, чего ждала электроника кузова.', care: null, sure: 'likely', src: ['https://bmwteka.com/en/fault-codes/bdc_g11-804070'] },
    '64:804081': { ru: 'Машина не смогла перейти в готовность к движению при запуске.', care: 'show', sure: 'known', src: ['https://bmwteka.com/en/fault-codes/bdc_g05-804081', 'https://g20.bimmerpost.com/forums/showthread.php?t=2171441'] },
    '109:802A1E': { ru: 'Сиденье не двигалось, потому что в этот момент запускался двигатель.', care: null, sure: 'known', src: ['https://bmwteka.com/en/fault-codes/fas_g11-802a1e', 'https://static.nhtsa.gov/odi/tsbs/2025/MC-11020931-0001.pdf'] },
    '86:801A55': { ru: 'Сработала сигнализация; причина записана в её собственной памяти.', care: null, sure: 'known', src: ['https://bmwteka.com/en/fault-codes/fzd_f40-801a55', 'https://static.nhtsa.gov/odi/tsbs/2021/MC-10187482-9999.pdf'] },
    '86:801A4A': { ru: 'Датчики наклона и движения в салоне у сигнализации были отключены; это отметка, а не поломка.', care: null, sure: 'known', src: ['https://bmwteka.com/en/fault-codes/fzd_f40-801a4a', 'https://www.bimmerfest.com/threads/strange-code-801a4a.1476797/'] },
    '64:80402F': { ru: 'Аккумулятор был полностью разряжен.', care: 'show', sure: 'known', src: ['https://bmwteka.com/en/fault-codes/bdc_g11-80402f', 'https://static.nhtsa.gov/odi/tsbs/2020/MC-10177628-9999.pdf'] },
    '64:804075': { ru: 'Реле питания в заднем блоке предохранителей ответило не то, чего ждала электроника; BMW связывала это с программой блока.', care: null, sure: 'known', src: ['https://bmwteka.com/en/fault-codes/bdc_g11-804075', 'https://static.nhtsa.gov/odi/tsbs/2019/MC-10166388-9999.pdf'] },
    '86:801A4C': { ru: 'У сирены сигнализации просела собственная батарейка.', care: 'show', sure: 'known', src: ['https://bmwteka.com/en/fault-codes/fzd_f40-801a4c', 'https://f80.bimmerpost.com/forums/showthread/1988578/801a4c-fault-code'] },
    '86:801A27': { ru: 'Не работает правая задняя лампа для чтения: обрыв или сама лампа.', care: null, sure: 'likely', src: ['https://www.cktec-germany.de/en/fault-codes.html'] },
    '86:801A28': { ru: 'Не работает левая задняя лампа для чтения: обрыв или сама лампа.', care: null, sure: 'likely', src: ['https://www.cktec-germany.de/en/fault-codes.html'] },
    '16:801C20': { ru: 'Общая память ошибок заполнена; о поломке самого блока это не говорит.', care: null, sure: 'known', src: ['https://techroute66.com/bmw-801c20-fault-code', 'https://www.justanswer.com/uk-car/iybuj-car-bmw-740xd-2011year-f01-my-battery-dead.html'] },
    '18:120308': { ru: 'Давление наддува было ниже нужного: начинают с утечек в патрубках; BMW описывала и ложные записи из-за программы.', care: 'show', sure: 'known', src: ['https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html', 'https://mostuned.com/en/fault-codes/120308-boost-pressure-too-low/', 'https://www.vehicleservicepros.com/tsbs/article/53094867/stopping-bmw-loss-of-power'] },
    '18:120408': { ru: 'Наддув был отключён для защиты: это следствие другой ошибки, смотреть нужно на неё.', care: 'show', sure: 'known', src: ['https://www.cktec-germany.de/en/fault-codes.html', 'https://f30.bimmerpost.com/forums/showthread.php?t=1924714'] },
    '18:118001': { ru: 'Смесь была слишком бедной: воздуха больше, чем нужно, или топлива меньше.', care: 'show', sure: 'known', src: ['https://www.cktec-germany.de/en/fault-codes.html', 'https://mostuned.com/en/fault-codes/'] },
    '18:118401': { ru: 'Смесь была слишком бедной, отклонение большое.', care: 'show', sure: 'likely', src: ['https://www.cktec-germany.de/en/fault-codes.html'] },
    '18:118002': { ru: 'Смесь была слишком богатой; BMW описывала такие записи зимой, в мороз.', care: 'show', sure: 'known', src: ['https://m.carcomplaints.com/BMW/X3/2018/tsbs/tsb-b110717.shtml', 'https://f30.bimmerpost.com/forums/showthread.php?t=2045580'] },
    '18:102002': { ru: 'Воздуха в двигатель пришло меньше, чем ожидалось; BMW описывала и ложные записи из-за программы.', care: 'show', sure: 'known', src: ['https://www.vehicleservicepros.com/tsbs/article/53094867/stopping-bmw-loss-of-power', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:133B04': { ru: 'Не регулируется подъём впускных клапанов (Valvetronic); BMW описывала и ложные записи из-за программы.', care: 'soon', sure: 'known', src: ['https://www.vehicleservicepros.com/tsbs/article/53094867/stopping-bmw-loss-of-power', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:130104': { ru: 'Заедает регулировка фаз впускного распредвала (VANOS).', care: 'show', sure: 'known', src: ['https://www.cktec-germany.de/en/fault-codes.html', 'https://static.nhtsa.gov/odi/tsbs/2014/SB-10053326-2955.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:130108': { ru: 'Впускной распредвал не дошёл до нужного положения (VANOS).', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2014/SB-10053326-2955.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:130304': { ru: 'Заедает регулировка фаз выпускного распредвала (VANOS).', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2014/SB-10053326-2955.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:130308': { ru: 'Выпускной распредвал не дошёл до нужного положения (VANOS).', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2014/SB-10053326-2955.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:130713': { ru: 'Клапан регулировки фаз на впуске не вышел в нужное положение (VANOS).', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2018/MC-10136333-9999.pdf', 'https://mostuned.com/en/fault-codes/'] },
    '18:130E20': { ru: 'Угол впускного распредвала относительно коленвала вышел за допуск.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2018/MC-10136333-9999.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:130F20': { ru: 'Угол выпускного распредвала относительно коленвала вышел за допуск.', care: 'show', sure: 'likely', src: ['https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:140010': { ru: 'Были пропуски зажигания в нескольких цилиндрах.', care: 'soon', sure: 'known', src: ['https://www.cktec-germany.de/en/fault-codes.html', 'https://mostuned.com/en/fault-codes/', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:140001': { ru: 'Были пропуски зажигания в нескольких цилиндрах, топливо отключалось, чтобы сберечь катализатор.', care: 'soon', sure: 'known', src: ['https://www.cktec-germany.de/en/fault-codes.html', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:140110': { ru: 'Были пропуски зажигания в 1-м цилиндре; BMW описывала и ложные записи из-за программы.', care: 'soon', sure: 'known', src: ['https://www.cktec-germany.de/en/fault-codes.html', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:140101': { ru: 'Были пропуски зажигания в 1-м цилиндре, топливо в него отключалось; BMW описывала и ложные записи из-за программы.', care: 'soon', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2014/MC-10148055-9999.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html', 'https://m.carcomplaints.com/Mini/Cooper/2014/tsbs/tsb-m121114.shtml'] },
    '18:140210': { ru: 'Были пропуски зажигания во 2-м цилиндре.', care: 'soon', sure: 'likely', src: ['https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:140310': { ru: 'Были пропуски зажигания в 3-м цилиндре.', care: 'soon', sure: 'known', src: ['https://www.cktec-germany.de/en/fault-codes.html', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:140410': { ru: 'Были пропуски зажигания в 4-м цилиндре.', care: 'soon', sure: 'known', src: ['https://www.cktec-germany.de/en/fault-codes.html', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:152108': { ru: 'Была сильная детонация в 1-м цилиндре, топливо в него отключалось.', care: 'soon', sure: 'likely', src: ['https://mostuned.com/en/fault-codes/'] },
    '18:160001': { ru: 'Пропадал сигнал датчика коленвала; двигатель может заглохнуть.', care: 'soon', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2019/MC-10163995-9999.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:160020': { ru: 'Датчик коленвала давал неверный сигнал; двигатель может заглохнуть.', care: 'soon', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2019/MC-10163995-9999.pdf', 'https://mostuned.com/en/fault-codes/160020-crankshaft-sensor/'] },
    '18:11A002': { ru: 'Давление топлива перед форсунками было слишком низким; часто это следом за сбоем датчика коленвала.', care: 'soon', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2019/MC-10163995-9999.pdf', 'https://mostuned.com/en/fault-codes/'] },
    '18:180001': { ru: 'Катализатор работает хуже нормы.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2019/MC-10163995-9999.pdf', 'https://mostuned.com/en/fault-codes/180001-catalytic-converter-efficiency/', 'https://www.cktec-germany.de/en/fault-codes.html'] },
    '18:180101': { ru: 'Второй катализатор работает хуже нормы.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2019/MC-10163995-9999.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:128902': { ru: 'Датчик кислорода перед катализатором отвечает медленно.', care: 'show', sure: 'likely', src: ['https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:12A308': { ru: 'Датчик кислорода после катализатора отвечает медленно.', care: 'show', sure: 'known', src: ['https://mostuned.com/en/fault-codes/', 'https://www.bimmerfest.com/threads/troubleshooting-codes-12a308-180001.1472448/'] },
    '18:190302': { ru: 'Небольшая негерметичность топливной системы по парам; начинают с крышки бака.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2023/MC-10239602-9999.pdf', 'https://carandproblems.com/bulletins/bmw/x5/10239602-bmw-x5-evap-micro-leak', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:190F08': { ru: 'Сбой в вентиляции топливного бака.', care: 'show', sure: 'known', src: ['https://www.bimmerfest.com/threads/tank-ventilation-system-malfunction-190f08-fault-code-permanently-solved.1430627/', 'https://obdthink.com/en/blog/bmw-190f08-fuel-tank-ventilation-malfunction', 'https://mostuned.com/en/fault-codes/'] },
    '18:191C02': { ru: 'Сбой в вентиляции топливного бака, на втором входе паров; BMW описывала и ложные записи из-за программы.', care: 'show', sure: 'known', src: ['https://www.vehicleservicepros.com/tsbs/article/53094867/stopping-bmw-loss-of-power', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:1D2008': { ru: 'Термостат завис открытым, двигатель медленно прогревается.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2020/MC-10172490-9999.pdf', 'https://mostuned.com/en/fault-codes/', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:1D2401': { ru: 'Неполадка в проводке управления термостатом.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2016/MC-10151305-9999.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:20A503': { ru: 'Насос охлаждения турбины ответил неверным сигналом.', care: 'show', sure: 'likely', src: ['https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:1A2806': { ru: 'Вентилятор охлаждения работал с ограничением; BMW описывала и ложные записи из-за программы.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2020/MC-10175269-9999.pdf', 'https://www.carcomplaints.com/BMW/X3/2020/tsbs/tsb-b121619.shtml', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:1A4007': { ru: 'Режим вентилятора охлаждения не совпал с ожидаемым; BMW описывала и ложные записи из-за программы.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2020/MC-10175269-9999.pdf', 'https://www.carcomplaints.com/BMW/X3/2020/tsbs/tsb-b121619.shtml', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:1C0102': { ru: 'Блок двигателя счёл давление масла низким; BMW описывала ложные записи из-за программы. Если горит лампа масла, заглушите двигатель.', care: 'show', sure: 'likely', src: ['https://www.vehicleservicepros.com/tsbs/article/53092474/false-low-oil-pressure-code-2019-07-29', 'https://m.carcomplaints.com/BMW/340/2016/tsbs/tsb-b120718.shtml', 'https://static.nhtsa.gov/odi/tsbs/2018/MC-10149572-9999.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '18:20E120': { ru: 'Шланг вентиляции картера отсоединён или повреждён; BMW описывала и ложные записи из-за программы.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2020/MC-10171484-9999.pdf', 'https://www.jb4tech.com/forum/non-engine-related/general-tech-support-tuning-advice-logs-and-help-me-posts/11989-'] },
    '18:123401': { ru: 'Привод заслонки турбины не прошёл настройку при холодном пуске.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2016/MC-10146784-9999.pdf', 'https://mostuned.com/en/fault-codes/'] },
    '18:213601': { ru: 'На стоянке машина расходовала больше тока, чем должна.', care: 'show', sure: 'known', src: ['https://f30.bimmerpost.com/forums/showthread.php?t=2067601', 'https://f30.bimmerpost.com/forums/showthread/2187930/battery-drain-while-parked-locked'] },
    '18:213B01': { ru: 'Машина считает аккумулятор изношенным или неисправным.', row: 'battery', care: 'show', sure: 'likely', src: ['https://static.nhtsa.gov/odi/tsbs/2013/MC-10150114-9999.pdf'] },
    '41:480A11': { ru: 'Датчик износа просит заменить передние тормозные колодки.', row: 'pads_front', care: 'soon', sure: 'likely', src: ['https://www.cktec-germany.de/en/fault-codes.html'] },
    '41:480A12': { ru: 'Датчик износа просит заменить задние тормозные колодки.', row: 'pads_rear', care: 'soon', sure: 'known', src: ['https://www.cktec-germany.de/en/fault-codes.html', 'https://f10.m5post.com/forums/showthread.php?t=2091513'] },
    '48:4823E1': { ru: 'Усилитель руля на мгновение отключился при запуске из-за просадки напряжения.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2013/MC-10149302-9999.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '24:CF0486': { ru: 'У коробки был сбой на линии связи с другими блоками; BMW лечила это программой двигателя.', care: 'show', sure: 'known', src: ['https://static.nhtsa.gov/odi/tsbs/2017/MC-10146571-9999.pdf', 'https://blog.mtautoparts.com/2026/11/bmw-fault-codes-list.html'] },
    '24:CF2C21': { ru: 'Коробка получила от двигателя негодный сигнал оборотов.', care: 'show', sure: 'likely', src: ['https://static.nhtsa.gov/odi/tsbs/2017/MC-10146572-9999.pdf'] },
    '109:802A18': { ru: 'Подогрев подушки сиденья отключался по ограничению мощности.', care: null, sure: 'likely', src: ['https://www.cktec-germany.de/en/fault-codes.html'] },
    '109:802A19': { ru: 'Подогрев спинки сиденья отключался по ограничению мощности.', care: null, sure: 'likely', src: ['https://www.cktec-germany.de/en/fault-codes.html'] },
    '109:802A30': { ru: 'Подогрев сиденья ослаблялся: машине не хватало электроэнергии.', care: null, sure: 'likely', src: ['https://www.cktec-germany.de/en/fault-codes.html'] }
});

/** Airbags, brakes, steering, the engine. */
const GRAVE = Object.freeze([1, 18, 19, 41, 48]);

const FAMILIES = Object.freeze([
    { id: 'net-egs', units: [24], match: /^CF/, ru: 'Коробка передач не получила данные от другого блока или получила негодные. Так бывает после разряженного аккумулятора; что именно пропало, по этому коду не нашли.' },
    { id: 'net-grave', units: GRAVE.concat(25, 28, 118), match: /^(C[0-9A-F]|D[0-9A-F]|E[0-9A-F])/, ru: 'Блок не получил данные от другого блока или получил устаревшие. Чем это грозит, по коду не нашли: пусть его прочтёт мастер.' },
    { id: 'chassis', units: [41, 48], match: /^48/, ru: 'Собственная запись блока тормозов или руля. Что она значит, не нашли: пусть её прочтёт мастер.' },
    { id: 'grave', units: [1, 41, 48], match: /^[0-9A-F]/, ru: 'Что значит эта запись, не нашли: пусть её прочтёт мастер.' },
    { id: 'net', units: null, match: /^(C[0-9A-F]|D[0-9A-F]|E[0-9A-F])/, ru: 'Блок не получил данные от другого блока или получил устаревшие. Что именно пропало, по коду не нашли.' },
    { id: 'body', units: null, match: /^80/, ru: 'Собственная запись блока кузова, крыши, сиденья или шлюза. Что она значит, не нашли.' },
    { id: 'engine', units: [18, 19], match: /^(1[0-9A-F]|2[01])/, ru: 'Собственная запись блока двигателя. Что она значит, не нашли.' },
    { id: 'gearbox', units: [24], match: /^4[24]/, ru: 'Собственная запись коробки передач. Что она значит, не нашли.' }
]);

module.exports = { UNITS, CODES, GRAVE, FAMILIES };
