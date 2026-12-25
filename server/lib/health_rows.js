'use strict';
/**
 * health_rows.js - the rows of the table of the car's technical state (server/HEALTH.md; the table itself: health.js): their groups, their
 * names in Russian, which cars have them, how long such a thing usually lasts, and what a paper's works, lines and words (paper.js) and BMW's
 * own list of services mean for them. Pure: tables and functions of texts.
 *
 *   const Rows = require('./health_rows');
 *   Rows.GROUPS                    [{ id, name }] in the table's order;   Rows.ROWS: [row] in the table's order;   Rows.row(id) -> row or null
 *   Rows.fits(row, car)            has such a car this row: true | false | null (not known: the row is there only when something is known of it)
 *   Rows.usual(row, car)           { km, months, why } | null: the default interval. Advice for ordinary cars, never BMW's; the one for this very car: intervals.js
 *   Rows.reads(paper, opts)        { work, facts, balance, works }: what a cleaned paper says was done to which rows
 *   Rows.weak(title, code)         'part' | 'checked' | 'advised' when a title says so of this work of paper.js («Долив масла», oil), else null
 *   Rows.which(id, paper)          of the things that can run side by side which one it is: ['casco'], ['liability', 'casco'], ['at']; [] when its words do not say; null: there is one of this row
 *   Rows.cbsOf(text)               BMW's vehicle.status.conditionBasedServices as sent -> [{ id, code, ym, km, status }], [] for none
 *   Rows.AMBIGUOUS                 the works that do not say which row they mean, and between which rows the owner chooses
 *
 * A row: { id, group, name, short (in a sentence, lower case), what (a word of a hint), codes: the works of paper.js that are this row's,
 *   bmw: BMW counts this work itself, until: the thing ends on a day (an insurance), soonDays, gone }.
 * car: { power: 'petrol' | 'diesel' | 'hybrid' | 'electric' | 'fuel' (it burns something, not known what) | null, awd: true | false | null }.
 *
 * kind of a fact, the strongest first: done (replaced, or changed), part (something of it: a top-up, the oil's filter alone), bought (a receipt
 * for the part: nobody says it was fitted), unsure (a work with a remark that this does not understand), advised (the workshop recommends it, or it
 * was put off or refused), checked (looked at, measured, cleaned, or plainly not done: not a new one).
 */

const GROUPS = Object.freeze([
    { id: 'engine', name: 'Двигатель' }, { id: 'drive', name: 'Трансмиссия' }, { id: 'brakes', name: 'Тормоза' }, { id: 'wheels', name: 'Колёса' },
    { id: 'cabin', name: 'Салон и кузов' }, { id: 'electrics', name: 'Электрика' }, { id: 'papers', name: 'Документы и осмотры' }
]);

const BURNS = ['petrol', 'diesel', 'hybrid', 'fuel'];
const burns = (car) => (car.power === null ? null : BURNS.indexOf(car.power) >= 0);
/** Some cars have it and some not, and nothing we are told says which. */
const maybe = () => null;
/** The oils of all-wheel drive by shafts (a hybrid may turn its rear wheels by a motor): there when the car is known to have it; else only a paper or the owner brings them. */
const driven = (car) => (car.awd === true && ['petrol', 'diesel', 'fuel'].indexOf(car.power) >= 0 ? true : null);

/**
 * The defaults: cautious, from public advice for ordinary cars (HEALTH.md «Where the defaults come from»), `why` is the owner's word on it. A
 * row without one says in `none` why there is no number.
 */
const ROWS = Object.freeze([
    { id: 'oil', group: 'engine', name: 'Масло и фильтр', short: 'масло', codes: ['oil'], bmw: true, fits: burns,
        usual: { km: 10000, months: 12, why: 'так обычно советуют для машин, которые ездят по городу: раз в год или чаще' } },
    { id: 'air_filter', group: 'engine', name: 'Воздушный фильтр', short: 'воздушный фильтр', codes: ['air_filter'], fits: burns,
        usual: { km: 30000, months: 36, why: 'в планах обслуживания обычных машин от 20 до 60 тысяч, в пыли чаще' } },
    { id: 'spark_plugs', group: 'engine', name: 'Свечи зажигания', short: 'свечи', codes: ['spark_plugs'], fits: (car) => (car.power === null || car.power === 'fuel' ? null : car.power === 'petrol' || car.power === 'hybrid'),
        usual: { km: 60000, months: null, why: 'обычно от 30 до 120 тысяч, у моторов с турбиной раньше' } },
    { id: 'coolant', group: 'engine', name: 'Антифриз', short: 'антифриз', codes: ['coolant'], fits: () => true,
        usual: { km: null, months: 60, why: 'обычно раз в 3–5 лет, у новых машин первый раз позже' } },
    { id: 'belt', group: 'engine', name: 'Ремень ГРМ и ролики', short: 'ремень ГРМ', codes: ['belt'], fits: (car) => (burns(car) === false ? false : null),
        usual: { km: 90000, months: 72, why: 'ранний край обычных сроков (60–240 тысяч, 6–10 лет); точный срок в сервисной книжке' } },
    { id: 'aux_belt', group: 'engine', name: 'Приводной ремень', short: 'приводной ремень', codes: [], fits: (car) => (burns(car) === false ? false : null),
        none: 'Меняют по состоянию: трещины и шум смотрят на обслуживании' },
    { id: 'fuel_filter', group: 'engine', name: 'Топливный фильтр', short: 'топливный фильтр', codes: ['fuel_filter'], fits: (car) => (burns(car) === false ? false : car.power === 'diesel' ? true : null),
        usual: (car) => ({ km: car.power === 'diesel' ? 30000 : 50000, months: null, why: car.power === 'diesel' ? 'обычно для дизеля' : 'обычно для бензина; бывает и на весь срок службы' }) },

    { id: 'gearbox_oil', group: 'drive', name: 'Масло в коробке', short: 'масло в коробке', codes: ['gearbox_oil'], fits: (car) => (car.power === 'electric' ? null : true),
        usual: { km: 80000, months: 96, why: 'обычный совет сервисов по автоматам; в книжке бывает «на весь срок»' } },
    { id: 'transfer_oil', group: 'drive', name: 'Масло в раздатке', short: 'масло в раздатке', codes: ['transfer_oil'], fits: driven,
        none: 'У разных машин срок разный: спросите сервис или поставьте свой' },
    { id: 'axle_oil', group: 'drive', name: 'Масло в редукторе', short: 'масло в редукторе', codes: ['axle_oil'], fits: driven,
        none: 'У разных машин срок разный: спросите сервис или поставьте свой' },
    { id: 'coupling_oil', group: 'drive', name: 'Масло в муфте полного привода', short: 'масло в муфте', codes: ['coupling_oil'], fits: (car) => (car.coupling === false ? null : driven(car)),
        none: 'У разных машин срок разный: спросите сервис или поставьте свой' },

    { id: 'pads_front', group: 'brakes', name: 'Передние колодки', short: 'передние колодки', codes: [], bmw: true, fits: () => true,
        none: 'Зависит от езды: толщину смотрят на каждом обслуживании' },
    { id: 'pads_rear', group: 'brakes', name: 'Задние колодки', short: 'задние колодки', codes: [], bmw: true, fits: () => true,
        none: 'Зависит от езды: толщину смотрят на каждом обслуживании' },
    { id: 'discs_front', group: 'brakes', name: 'Передние диски', short: 'передние диски', codes: [], fits: () => true, none: 'Меняют по толщине, а не по сроку' },
    { id: 'discs_rear', group: 'brakes', name: 'Задние диски', short: 'задние диски', codes: [], fits: () => true, none: 'Меняют по толщине, а не по сроку' },
    { id: 'brake_fluid', group: 'brakes', name: 'Тормозная жидкость', short: 'тормозная жидкость', codes: ['brake_fluid'], bmw: true, fits: () => true,
        usual: { km: null, months: 24, why: 'обычный совет: раз в два года, она набирает воду' } },

    { id: 'tyres_summer', group: 'wheels', name: 'Летние шины', short: 'летние шины', codes: [], fits: () => true, none: 'Меняют по протектору и возрасту' },
    { id: 'tyres_winter', group: 'wheels', name: 'Зимние шины', short: 'зимние шины', codes: [], fits: () => true, none: 'Меняют по протектору и возрасту' },
    { id: 'tyres_all', group: 'wheels', name: 'Всесезонные шины', short: 'всесезонные шины', codes: [], fits: maybe, none: 'Меняют по протектору и возрасту' },
    { id: 'wheel_swap', group: 'wheels', name: 'Смена колёс', short: 'смена колёс', codes: ['wheel_swap'], fits: maybe, none: 'По сезону' },
    { id: 'alignment', group: 'wheels', name: 'Развал-схождение', short: 'развал-схождение', codes: ['alignment'], fits: () => true, none: 'Делают после ремонта подвески, удара или если машину тянет в сторону' },

    { id: 'cabin_filter', group: 'cabin', name: 'Фильтр салона', short: 'фильтр салона', codes: ['cabin_filter'], fits: () => true,
        usual: { km: 20000, months: 12, why: 'обычный совет автоклубов: раз в год' } },
    { id: 'wipers', group: 'cabin', name: 'Щётки', short: 'щётки', codes: ['wipers'], fits: () => true, usual: { km: null, months: 12, why: 'обычно раз в год' } },
    { id: 'aircon', group: 'cabin', name: 'Кондиционер', short: 'кондиционер', codes: ['aircon'], fits: () => true, usual: { km: null, months: 24, why: 'обычно обслуживание раз в 2–3 года' } },

    { id: 'battery', group: 'electrics', name: 'Аккумулятор 12 В', short: 'аккумулятор', codes: ['battery'], fits: () => true, none: 'Меняют по состоянию; обычно служит 3–6 лет' },

    { id: 'inspection', group: 'papers', name: 'Техосмотр', short: 'техосмотр', codes: ['inspection'], bmw: true, until: true, fits: () => true, none: 'Срок зависит от страны: поставьте дату' },
    { id: 'vehicle_check', group: 'papers', name: 'Осмотр по счёту BMW', short: 'осмотр', codes: [], bmw: true, fits: maybe, none: 'Срок считает сама машина' },
    { id: 'insurance', group: 'papers', name: 'Страховка', short: 'страховка', codes: ['insurance'], until: true, fits: () => true,
        usual: { km: null, months: 12, why: 'обычно полис на год; точную дату лучше поставить' } },
    { id: 'registration', group: 'papers', name: 'Регистрация', short: 'регистрация', codes: ['registration'], until: true, fits: maybe, none: 'Срок зависит от страны: поставьте дату' },
    { id: 'vignette', group: 'papers', name: 'Виньетка', short: 'виньетка', codes: ['vignette'], until: true, soonDays: 3, gone: 7, fits: maybe, none: 'Поставьте дату, до которой действует' }
].map(Object.freeze));
const BY_ID = new Map(ROWS.map((r) => [r.id, r]));
const row = (id) => (typeof id === 'string' && BY_ID.get(id)) || null;
const fits = (r, car) => r.fits(car);
const usual = (r, car) => (typeof r.usual === 'function' ? r.usual(car) : r.usual) || null;

const AXLES = { pads: ['pads_front', 'pads_rear'], discs: ['discs_front', 'discs_rear'], tyres: ['tyres_summer', 'tyres_winter', 'tyres_all'], drive: ['coupling_oil', 'transfer_oil', 'axle_oil'], belts: ['belt', 'aux_belt'] };
/** What is asked of the owner when a paper names the work and not the place. */
const AMBIGUOUS = Object.freeze({
    pads: { text: 'Какие колодки?', got: 'колодки', rows: AXLES.pads, options: [['Передние', ['pads_front']], ['Задние', ['pads_rear']], ['И те и другие', AXLES.pads]] },
    discs: { text: 'Какие тормозные диски?', got: 'тормозные диски', rows: AXLES.discs, options: [['Передние', ['discs_front']], ['Задние', ['discs_rear']], ['И те и другие', AXLES.discs]] },
    tyres: { text: 'Какие шины?', got: 'шины', rows: AXLES.tyres, options: [['Летние', ['tyres_summer']], ['Зимние', ['tyres_winter']], ['Всесезонные', ['tyres_all']]] },
    drive: { text: 'Где меняли масло?', got: 'масло для привода', rows: AXLES.drive, options: [['В муфте', ['coupling_oil']], ['В раздатке', ['transfer_oil']], ['В редукторе', ['axle_oil']]] },
    belts: { text: 'Какой ремень?', got: 'ремень', rows: AXLES.belts, options: [['ГРМ', ['belt']], ['Приводной', ['aux_belt']], ['Оба', AXLES.belts]] }
});

/* ---------------- a paper's words ---------------- */

const isNum = (v) => typeof v === 'number' && isFinite(v);

const B = '(?<![\\p{L}\\d])';                                   // the beginning of a word, in any alphabet
const re = (s) => new RegExp(s.replace(/~/g, B), 'iu');
/**
 * The things a line may be about. Russian (Claude writes the names in it), and the printed line in English, German and Serbian. What a line
 * names first counts when it is one of OTHER: «датчик износа колодок», «крышка масляного фильтра» are no pads and no filter, «колодки и датчик» are.
 */
const OTHER = re('датчик|суппорт|скоб|направляющ|шланг|трубк|~болт|~винт|sensor|caliper|bremssattel|čeljust|опор|крышк|прокладк|поддон|радиатор|бачок|насос|помп|компрессор|клемм');
const OIL_IN = 'масл(?:(?!масл).)*?';
const THINGS = [
    ['pads', re('колод(к|ок)|brake pad|bremsbel[aä]g|plo[čc]ic')],
    ['discs', re('\\u0001 ?(и|,|/|\\+) ?(\\p{L}+ )?диск(?!\\p{L}* сцепл)|(передн|задн)\\p{L}* диск|тормозн\\p{L}* диск|диск\\p{L}* тормозн|brake dis[ck]|bremsscheib|disk\\p{L}* (kočn|kocn)|kočion\\p{L}* disk')],
    ['brake_fluid', re('тормозн\\p{L}* жидк|жидкост\\p{L}* тормозн|~тормозух|brake fluid|bremsfl[uü]ssig|kočion\\p{L}* (te[čc]nost|ulje)|~dot ?[45]')],
    ['cabin_filter', re('фильтр\\p{L}* (салон|кабин)|салонн\\p{L}* фильтр|микрофильтр|cabin filter|microfilter|innenraumfilter|mikrofilter|pollenfilter|filter\\p{L}* (kabin|klim|polen)')],
    ['air_filter', re('воздушн\\p{L}* фильтр|фильтр\\p{L}* (воздушн|воздух)|air filter|luftfilter|filter\\p{L}* vazduh')],
    ['fuel_filter', re('топливн\\p{L}* фильтр|фильтр\\p{L}* топлив|fuel filter|kraftstofffilter|filter\\p{L}* gori')],
    ['oil_filter', re('маслян\\p{L}* фильтр|фильтр\\p{L}* (масл|двигател)|oil filter|[oö]lfilter|filter\\p{L}* ulj')],
    ['coupling_oil', re(OIL_IN + '(муфт|haldex|халдекс)|(муфт|haldex|халдекс).*масл|(haldex|kupplung).*([oö]l|ulj)|([oö]l|ulj).*(haldex|lamellenkupplung)')],
    ['transfer_oil', re(OIL_IN + 'раздат|раздат.*масл|transfer (case|box).*oil|oil.*transfer|verteilergetriebe|razvodn')],
    ['axle_oil', re(OIL_IN + '(редуктор|дифференциал|~мост)|(редуктор|дифференциал|~мост).*масл|differential.*(oil|[oö]l)|(oil|[oö]l).*(differential|hinterachs)|hinterachsgetriebe|diferencijal')],
    ['gearbox_oil', re(OIL_IN + '(короб|акпп|кпп|мкпп|dsg|трансмисс|~atf)|(короб|акпп|кпп|мкпп|dsg).*масл|трансмиссионн\\p{L}* масл|gearbox oil|transmission (oil|fluid)|getriebe[oö]l|ulj\\p{L}* (menja|za menja)|~atf(?![\\p{L}])')],
    ['other_oil', re(OIL_IN + '(~гур|гидроусил|компрессор|кондиц|вилк|цеп)')],
    ['oil', re('масл|~[oö]lwechsel|oil change|zamen\\p{L}* (motornog )?ulja|engine oil|motor[oö]l|motorn\\p{L}* ulj|ulj\\p{L}* motor|~\\d{1,2}w-?\\d{2}(?!\\d)')],
    ['spark_plugs', re('свеч|spark plug|z[uü]ndkerz|sve[ćc]ic')],
    ['coolant', re('антифриз|охлаждающ\\p{L}* жидк|тосол|coolant|k[uü]hlmittel|frostschutz|antifriz|rashladn')],
    // the belt of the camshaft, the one that drives the generator, and one of which only «ремень» is said
    ['belt', re('~рем(ен|н)\\p{L}*( \\p{L}+)? грм(?!\\p{L})|~грм(?!\\p{L})|зубчат\\p{L}* рем|рем(ен|н)\\p{L}* (\\p{L}+ )?газорасп|timing belt|zahnriemen|zup[čc]ast\\p{L}* kai[šs]')],
    ['aux_belt', re('(приводн|поликлин|ручейк|навесн)\\p{L}* рем|рем(ен|н)\\p{L}* ((привод|навесн)\\p{L}*|(\\p{L}+ )?(генерат|кондиц|гур(?!\\p{L})|помп))|keilr(ippen)?riemen|serpentine|(drive|alternator|accessory) belt|(pk|klinast)\\p{L}* kai[šs]')],
    ['belts', re('~рем(ен|н)|~ролик|kai[šs]|riemen(?!\\p{L})|~belt')],
    ['wheel_swap', re('(сезонн|смен|замен|перестанов|установк)\\p{L}* (комплект\\p{L}* )?кол[её]с|переобу|шиномонтаж|wheel (change|swap)|r[aä]derwechsel|radwechsel|zamena (guma|to[čc]kova)')],
    ['balance', re('балансиров|balanc|auswucht|balansir')],
    ['alignment', re('развал|схожден|alignment|achsvermess|spureinstell|reglaž\\p{L}* trap|centriranje trapa')],
    ['tyres', re('~шин[аыуе]?(?!\\p{L})|~резин|~покрыш|tyre|~tires?(?!\\p{L})|reifen|~gum[aeu](?!\\p{L})')],
    ['wipers', re('стеклоочист|дворник|~щ[её]т(к|ок)\\p{L}* (стекл|лобов|задн)|~щ[её]тки(?! (ген|ст))|wiper|scheibenwisch|wischbl|bris[ae][čc]')],
    ['aircon', re('кондиционер|хладагент|фреон|air ?con|klimaanlage|klimaservice|klima ure|freon')],
    ['battery', re('аккумулятор|~акб(?!\\p{L})|starterbatter|12 ?v batter|car battery|akumulator')],
    ['vignette', re('виньет|vignet|vinjet')],
    ['insurance', re('страхов|страховк|полис|~осаго|~каско|insurance|versicherung|osiguranj|polis[ae]')],
    ['registration', re('регистрац|registration|zulassung|registracij')],
    ['inspection', re('техосмотр|технич\\p{L}* осмотр|~(т[üu]v|tuv)(?!\\p{L})|hauptuntersuchung|tehni[čc]k\\p{L}* pregled')],
    ['brakes', re('тормоз|brake|brems|kočni|kocni')]
];
/* What a line says happened, by its words. The order in which they are asked is verbOf()'s. */

/** Plainly not done. */
const NOT = re('не (требу|нужн|меня|замен|выполн|произв|пров[оеё]д|дела|сдела|стал|понадоб|усп|потреб)|без замен|отмен(а|ы|ен|ён|ил)|аннулир|оставлен|оставил|nicht (n[oö]tig|erforder|gemacht|durchgef|ersetzt|erneuert|gewechselt)|storniert|not (required|done|replaced|necessary)|cancel|nije (potrebn|ura|zamenj|menj|rađ)|otkazan');
/** Put off, refused, or still to come: it stands to be done. */
const LATER = re('~отказ(?!\\p{L})|отказал|отказ\\p{L}* (от|клиент|заказчик|владел)|(клиент|заказчик|владел)\\p{L}* (отказ|против)|отклон[её]?н|отлож|перенес[её]?н|перенесл|предлож|предлаг|через (около )?\\d|при следующ|на следующ|в следующ|до следующ|~позже|~позднее|~пора|~надо|~нужн|~план(?!ов)|запланир|~запис(ь|ан\\p{L}*) на(?!\\p{L})|abgelehnt|verschoben|sp[aä]ter|n[aä]chste[nrs]? (besuch|mal|service)|declin|postpon|deferred|odbij|odlo[žz]en|slede[ćc]');
const ADVISED = re('рекоменд|~совет|требует|требуют|понадоб|необходим|желательн|~скоро|под замену|на исходе|к замене|empfohl|empfehl|preporu|recommend');
/** «При необходимости замена»: nobody says whether it was. */
const IF = re('(при|по) необходим|~если(?!\\p{L})|bei bedarf|if (needed|necessary)|po potrebi');
/** «Следующая замена масла 52 000 км»: a word on the next time and not on this one. */
const NEXT = re('^\\P{L}*следующ\\p{L}* (замен|обслуж|сервис|визит|то(?!\\p{L}))|^\\P{L}*n[aä]chste\\p{L}* (service|wechsel|[oö]lwechsel)|^\\P{L}*(next|slede[ćc])');
const CHECKED = re('провер|осмотр|диагност|контрол|измер|замер|(?<!стекло)очист|чистк|промыв|смазк|проточк|регулиров|прокачк|подготов|inspect|~check|pr[uü]f|kontrol|pregled|prover|reinig|~messen');
const REPLACED = re('замен|~смен|~меня|~поменя|установ|~нов(ый|ые|ая|ое)|~монтаж|~залив|~залит|заправ|replac|wechsel|ersetz|erneuer|zamen|zamjen|ugradnj|renew|~fitt(ed|ing)');
/** Taken off and put back: nothing new. */
const REFIT = re('снят\\p{L}*[ /,и-]+(постанов|установ)\\p{L}*|с\\/у(?!\\p{L})|aus- und einbau|aus.?und.?einbauen|remove and refit');
const TOPUP = re('доли(в|т|л)|доль[ёе]|~подли(в|т|л)|~добавл|top(ping|ped)?.?up|nachf[uü]ll|nachgef[uü]ll|dolivanj|dosipanj');
/** How it stands, and nothing of a work: what a workshop finds. Of a line with a price only the first: «толщина 12 мм» can be what was bought. */
const FOUND = re('остат(ок|к)|изнош|~теч(ь|и|ет|ью)(?!\\p{L})|подт[её]к|пот[её]к|запотев|неисправ|не работа|verschlissen|abgenutzt|undicht|worn|leak|istro[šs]en|curenj'), STANDS = re('износ|толщин|~норм|состоян|~уров|трещин|люфт|~стар(ые|ый|ая|ое)(?!\\p{L})|(колод|bel[aä]g|pads?|plo[čc]ic).*?(?<![\\d.,])\\d([.,]\\d)? ?(мм|mm)(?!\\p{L})|verschlei[sß]|habanj');
/** Found so that it asks for a new one: a look that found this does not end a former advice. */
const WORN = re('остат|изнош|износ|~теч|подт[её]к|пот[её]к|трещин|люфт|минимал|предел|критич|~стар|\\d ?(мм|mm)|verschl|worn|leak|undicht|istro'), FINE = re('норм|хорош|допуст|исправ|без износ|~ок(?!\\p{L})|~ok(?!\\p{L})|in ordnung|u redu');
const VERBS = [NOT, LATER, ADVISED, IF, CHECKED, REPLACED, TOPUP, FOUND, STANDS, re('снят|постанов|\\u0002')];
/** What a paper calls itself that only a workshop writes; what a receipt is for; what is offered and not done yet; lines that are no work on a car. */
const DOC = re('заказ.?наряд|~наряд|~акт(?!\\p{L})|шиномонтаж|work ?order|repair order|werkstatt|reparatur|radni nalog');
const SHOP = re('покупк|магазин|запчаст|товарн|~набор|расходник|~для (то(?!\\p{L})|тех|замен|сервис|ремонт|обслуж)|parts receipt|ersatzteil');
const OFFER = re('~смет|предварит|калькуляц|предложен|~оценка|расч[её]т стоим|~запись на(?!\\p{L})|kostenvoranschlag|angebot|estimate|~quote|proforma|предрачун|predra[čc]un|ponuda');
const EXTRA = re('доставк|упаков|пересыл|курьер|почтов|посылк|самовывоз|комисси|залог|депозит|утилизац|~подбор|консультац|delivery|shipping|versand|~porto|dostav|pakovan|po[šs]tarin|isporuk'), OFF = re('^\\P{L}*(скидк|rabatt|discount|popust)');
/** Money or goods given back. */
const REFUND = re('~возврат(а|у|ом)?(?!\\p{L})|~сторно|refund|~returned?(?!\\p{L})|gutschrift|r[uü]ckgabe|erstattung|~storno|~povrat(?!n)|~povra[ćc]aj'), GIVES = /^\P{L}*(?:возврат|refund|gutschrift|povrat)/iu;
/** «Промывка двигателя перед заменой масла»: what is named after it is only the occasion. In Russian by the case: «колодки перед, замена» are front ones. */
const BEFORE = re('~перед (\\p{L}+(ой|ей) )?(замен|смен|установк)(ой|ою)(?!\\p{L})|~до (\\p{L}+(ой|ей) )?(замены|смены|установки)(?!\\p{L})|~(перед монтажом|до монтажа)(?!\\p{L})|~vor (dem |der |einem )?(\\p{L}*wechsel|austausch)(?!\\p{L})|~(pre|pred|prije) zamen\\p{L}*|before (the )?(changing|replacing|(\\p{L}+ ){0,2}(change|replacement))(?!\\p{L})');
/** A title that begins with the work itself. */
const BEGINS = /^\P{L}*(?:(?:планов|регулярн)\p{L}* )?(?:замен|смен|установ|ремонт|обслуж|тех\p{L}*(?: |-)?обслуж|техобслуж|то(?!\p{L}))/iu;
const FRONT = re('передн|~пер(?=\\.)|~перёд|~перед(?= *([,.;)/]|$))|~front|vorn|vorder|~va(?!\\p{L})|prednj|предн'), REAR = re('задн|~зад(?!\\p{L})|~rear|hint|~ha(?!\\p{L})|zadnj|stražnj');
const SUMMER = re('летн|summer|sommer|letnj|ljetn'), WINTER = re('зимн|~зима|winter|zimsk|шипов'), ALL = re('всесез|all.?season|ganzjahr|celogodi|cjelogodi');

/** What only looks like one of the things or like a word on the work. */
const ASIDE = [
    [/рем(?:ен|н)\p{L}* безопасн\p{L}*|seat ?belts?|sicherheitsgurt\p{L}*|sigurnosn\p{L}* poja\p{L}*/giu, ' '],
    [/((?:датчик|индикатор|сенсор|sensor)\p{L}*) износ\p{L}*/giu, '$1'], [/verschlei(?:ß|ss)(?=(?:sensor|anzeig|warn))/giu, ''],
    [/колод\p{L}* (?:стояночн|ручн)\p{L}*(?: тормоз\p{L}*)?/giu, ' '],
    [/рекоменд\p{L}* (?:bmw|производ|завод|изготов)\p{L}*/giu, ' '], [/(?:оставш|остаточн)\p{L}*/giu, ' ']
];

/** Everything a clause names, each once, and where the first of it stands: what was found is taken out, so that «масляный фильтр» is no «масло». pads: they were named before in the line. */
function things(text, pads) {
    const out = [], lead = pads ? '\u0001 и ' : '', all = lead + text, other = OTHER.exec(all);
    let left = all, first = Infinity;
    THINGS.forEach((t) => {
        const m = t[1].exec(left);
        if (!m || (t[0] === 'brakes' && out.length) || (t[0] === 'belts' && (out.indexOf('belt') >= 0 || out.indexOf('aux_belt') >= 0))) return;
        first = Math.min(first, m.index);
        left = left.slice(0, m.index) + '\u0001'.repeat(m[0].length) + left.slice(m.index + m[0].length);
        out.push(t[0]);
    });
    return other && other.index < first ? { list: [], first: Infinity } : { list: out, first: first - lead.length };
}
/** Front, rear, both, or none said. */
const axle = (rows, text) => { const f = FRONT.test(text), r = REAR.test(text); return f || r ? rows.filter((x, i) => (i ? r : f)) : null; };
const PLACE = new RegExp([FRONT, REAR, SUMMER, WINTER, ALL].map((r) => r.source).join('|'), 'iu'), placeOf = (text) => (text.match(new RegExp(PLACE.source + '\\p{L}*', 'giu')) || []).join(' ');
const season = (text) => (ALL.test(text) ? 'all' : WINTER.test(text) && !SUMMER.test(text) ? 'winter' : SUMMER.test(text) && !WINTER.test(text) ? 'summer' : null);

/** The name of these is the work itself: «шиномонтаж», «развал-схождение». */
const DOING = ['wheel_swap', 'alignment', 'aircon', 'inspection', 'balance'];

const RANK = ['done', 'part', 'bought', 'unsure', 'advised', 'checked'];
const strong = (a, b) => (a === null ? b : b === null || RANK.indexOf(a) <= RANK.indexOf(b) ? a : b), weakest = (a, b) => (strong(a, b) === a ? b : a);
const where = (text) => FRONT.test(text) || REAR.test(text) || season(text) !== null;

/** Words after a work that change nothing: «(гарантийная)», «: 5 литров синтетики». Anything else there, in plain Russian words, is a remark that this does not understand. */
const REMARK = /[(:]\s*([^()]*)\)?\s*$|\s[—–-]\s+([^—–]*)$/u;
const KNOWN = /^(?:гарант|работ|комплект|оригинал|материал|выполн|сделан|готов|включ|регламент|планов|полн|частичн|аппаратн|ручн|двигател|мотор|короб|салон|фильтр|клиент|заказчик|детал|запчаст|ос[ьией]|сторон|лев|прав|подар|акци|скидк|беспл|бесплатн|штук|литр|синтет|полусинт|минерал|дизел|бензин|турб|верхн|нижн|внутр|наруж|обе|оба|все|два|две|три|четыр|нов|стар|служб|датчик|прокладк|болт|шайб)/u;
function remark(text) {
    const m = REMARK.exec(text), t = m ? (m[1] || m[2] || '').trim() : '', w = t.match(/\p{L}{3,}/gu) || [];
    return w.length > 0 && !/\d/.test(t) && w.every((x) => /^[а-яё]+$/.test(x)) && !w.some((x) => KNOWN.test(x)) && !things(t).list.length && !where(t);
}

/** One clause -> { v: 'done' | 'part' | 'unsure' | 'advised' | 'checked' | null (it only names the thing), no: it says that it was not done, found, worn, at: where the word stands }. */
function verbOf(text, priced) {
    const rest = text.replace(/\u0002/g, ' '), done = REPLACED.test(rest), at = VERBS.reduce((a, r) => { const m = r.exec(text); return m ? Math.min(a, m.index) : a; }, Infinity);
    const is = (v, o) => Object.assign({ v, no: false, found: false, worn: false, next: false, at }, o);
    if (NEXT.test(text)) return is(null, { next: true });
    if (NOT.test(text)) return is('checked', { no: true });
    if (IF.test(text)) return is(done || CHECKED.test(text) || TOPUP.test(text) ? 'checked' : null);
    if (LATER.test(text)) return is('advised', { no: true });
    if (ADVISED.test(text)) return is('advised');
    if (TOPUP.test(text)) return is('part');
    if (done) return is(remark(text) ? 'unsure' : 'done');
    const found = FOUND.test(text) || (!priced && STANDS.test(text)), worn = WORN.test(text) && !FINE.test(text);
    return rest !== text || CHECKED.test(text) || found ? is('checked', { found, worn }) : is(null);
}

/** Where a line may fall into clauses; those that say nothing of their own are put together again. */
const CUT = /\s*(?:[;+]|,(?!\d)|\/(?!\d)|\.(?=\s+\p{L}))\s*|\s+(?:и|а|но|und|and|i|sa|mit|with)\s+|\s+(?=(?:при(?! (?:следующ|необходим))|без|после|с|со)\s)/giu;
const FILL = /^(?:ос[ьией]|сторон|сам|тоже|также|только|клиент|заказчик|владел|мост|колес|колёс|работ|следующ|визит|раз|весн|лет|зим|осен|комплект|полн|штук|детал|запчаст|дв[аеу]|об[ае]|их|его|это|был|была|было)/u;
/** The clause has no other thing in it than its word on the work: «отказ клиента», «задних: проверка». */
const bare = (text) => text.toLowerCase().split(/[^\p{L}\d\u0002]+/u).filter((w) => w.length > 2 && !/^\d/.test(w) && !VERBS.some((r) => r.test(w)) && !where(w) && !FILL.test(w)).length === 0;
/** «Рекомендуется: замена масла, замена колодок»: the first word is said of all that follow, but for what is told as done. */
const HEADS = re('^\\P{L}*(рекоменд|совет|требует|требуют|необходим|нужн|надо|предлож|предлаг|empfohl|recommend|preporu)'), TOLD = re('замен[её]н|заменил|поменял|установлен|залит|выполнен|сделан|ersetzt|gewechselt|erneuert|replaced|zamenjen');
const PLACED = ['pads', 'discs', 'tyres'];

/**
 * The oil is of each place of a list: «масла в муфте, раздатке и редукторе», «масла и фильтра: задний редуктор и муфта», «масла АКПП/раздатки». Behind a place that was
 * named, or behind «масла в». «Муфты заднего моста» is one place, «в переднем и заднем редукторах» are one row.
 */
const SPOT = '(?:муфт|haldex|халдекс|раздат|редуктор|дифференц|мост(?!ик)|короб|[ам]?кпп)';
const OILS = new RegExp(('(?<=масл(?!ян)\\p{L}*[^.;]*(?:~двигател|~мотор|' + SPOT + ')[^.;]*(?:,|\\sи|\\/|\\+)\\s*)(?:в\\s+)?(?=(?:(?:передн|задн|центральн|межосев)\\p{L}*\\s+)?' + SPOT + ')|(?<=масл\\p{L}* в [^.;:]*(?:,|\\sи)\\s+)(?:в\\s+)?(?=' + SPOT + ')').replace(/~/g, B), 'giu');
const ALSO = /^\s*(?:,|\/|и|und|and|i)\s*$/iu;
/** Takes the occasions out of a text: «перед заменой колодок и дисков», up to the next word on a work. -> { text, names: the things that were only named so }. */
function occasions(text) {
    const names = [];
    for (let m = BEFORE.exec(text); m; m = BEFORE.exec(text)) {
        const rest = text.slice(m.index + m[0].length), cuts = Array.from(rest.matchAll(CUT), (x) => [x.index, x.index + x[0].length, x[0]]).concat([[rest.length, rest.length, '']]), verb = (s) => VERBS.reduce((a, r) => { const v = r.exec(s); return v ? Math.min(a, v.index) : a; }, Infinity);
        let i = 0;
        while (ALSO.test(cuts[i][2]) && verb(rest.slice(cuts[i][1], cuts[i + 1][0])) === Infinity) i++;
        const end = Math.min(cuts[i][0], verb(rest));
        names.push(...things(m[0] + rest.slice(0, end)).list);
        text = text.slice(0, m.index) + ' ' + rest.slice(end);
    }
    return { text, names };
}

/** A text of a line -> { list: [{ what, text (that says the place), v, no, worn, found }], bare: the word on the work of a text that names nothing, or null }. */
function parse(raw, priced) {
    let text = ASIDE.reduce((s, x) => s.replace(x[0], x[1]), raw).replace(OILS, 'масла в ');
    text = occasions(text).text.replace(REFIT, (m) => '\u0002'.repeat(m.length));
    const segs = [], units = [];
    let from = 0, and = false;
    for (const m of text.matchAll(CUT)) { segs.push({ s: from, e: m.index, and }); from = m.index + m[0].length; and = /[и+/]|und|and|^\s*i\s/iu.test(m[0]); }
    segs.push({ s: from, e: text.length, and });
    const look = (u) => { u.text = text.slice(u.s, u.e); const t = things(u.text, units.some((x) => x !== u && x.what.indexOf('pads') >= 0)), v = verbOf(u.text, priced); return Object.assign(u, v, { what: v.next ? [] : t.list, post: v.v !== null && v.at > t.first }); };
    segs.filter((x) => x.e > x.s).forEach((x) => {
        const u = look(Object.assign({}, x)), last = units[units.length - 1];
        // what has no word of its own on the work belongs to what stands before it: «замена передних» + «задних колодок», «колодок» + «передняя ось»
        if (last && u.v === null && !u.next && (!last.what.length || !u.what.length)) { last.e = u.e; look(last); } else units.push(u);
    });
    const known = (i) => units[i] && units[i].what.length > 0, before = (i) => { for (let k = i - 1; k >= 0; k--) if (known(k)) return k; return -1; };
    units.forEach((u) => { u.bare = !u.what.length && u.v !== null && bare(u.text); });
    // «колодок передних, проверка задних»: the things are those that were named, or that come
    units.forEach((u, i) => {
        if (!u.bare || !where(u.text)) return;
        const l = units.slice(0, i).reverse().concat(units.slice(i + 1)).find((x) => x.what.some((w) => PLACED.indexOf(w) >= 0));
        if (l) u.what = l.what.filter((w) => PLACED.indexOf(w) >= 0);
    });
    let head = HEADS.test(text) ? 'advised' : null;
    units.forEach((u, i) => {
        if (u.what.length || !u.bare) return;
        const next = units[i + 1], k = before(i);
        if (next && next.and && next.what.length && next.v !== null && !next.no && !u.no && u.v !== 'advised') { next.v = strong(next.v, u.v); return; }
        if (k < 0) { if (u.no || u.v === 'advised') head = head || u.v; return; }
        // all that hangs on one word on the work: it and the things after it
        let a = k;
        while (a > 0 && units[a].v === null && known(a - 1)) a--;
        const run = units.slice(a, k + 1), one = run[0].v !== null;
        if (u.no || u.v === 'advised') run.forEach((x) => Object.assign(x, { v: u.v, no: u.no }));
        else if (one) run[0].v = strong(run[0].v, u.v); else run.forEach((x) => { x.v = u.v; });
        run.forEach((x) => { x.worn = x.worn || u.worn; });
    });
    if (head) units.forEach((u) => { if (u.what.length && (u.v === 'done' || u.v === null) && !TOLD.test(u.text)) Object.assign(u, { v: head, no: true }); });
    const list = [];
    units.forEach((u, i) => {
        if (!u.what.length) return;
        const k = before(i), prev = k < 0 ? null : units[k], next = units.slice(i + 1).find((x) => x.what.length && x.own !== false && x.v !== null) || null, own = u.v !== null;
        if (!own) {
            const n = next && next.post ? next : null, from1 = prev && prev.v !== null ? prev : null, by = from1 && n && !u.and ? (from1.post || weakest(from1.v, n.v) === n.v ? n : from1) : from1 || n;
            u.own = false;
            if (by) Object.assign(u, { v: by.v, no: by.no, worn: by.worn, found: by.found, post: by.post });
        }
        // the place: its own, that of what stands before it, or an adjective behind the last of a list
        const near = where(u.text) ? u : units.slice(0, i).reverse().find((x) => x.what.length && where(x.text)) || units.slice(i + 1).filter((x) => x.what.length && x.own !== true && where(x.text)).find((x) => things(x.text, true).first < x.text.search(PLACE)) || null;
        u.what.forEach((what) => list.push({ what, text: near && near !== u ? u.text + ' ' + placeOf(near.text) : u.text, v: !own && !head && DOING.indexOf(what) >= 0 ? null : u.v, no: u.no, worn: u.worn, found: u.found }));
    });
    const alone = units.filter((u) => u.v !== null && u.bare);
    return { list, bare: list.length || !alone.length ? null : alone[alone.length - 1] };
}

/** A line's name and what is printed: the same thing said twice, in two languages. */
function linesOf(x, priced) {
    const n = parse(x.name, priced), o = x.orig ? parse(x.orig, priced) : null;
    if (!o) return n.list;
    const fill = (l, other, more) => l.map((e) => Object.assign({}, e, l.length === 1 && !where(e.text) ? { text: e.text + ' ' + more } : {}, e.v === null && other ? { v: other.v, no: other.no, worn: other.worn, found: other.found } : {}));
    if (!o.list.length) return fill(n.list, o.bare, x.orig);
    if (!n.list.length) return fill(o.list, n.bare, x.name);
    return n.list.concat(o.list).map((e) => e.what).filter((w, i, a) => a.indexOf(w) === i).reduce((out, what) => {
        const a = n.list.filter((e) => e.what === what), b = o.list.filter((e) => e.what === what);
        if (!a.length || !b.length) return out.concat(a, b);
        if (a.length > 1 || b.length > 1) return out.concat(a.length >= b.length ? a : b);
        const v = weakest(a[0].v, b[0].v) || a[0].v || b[0].v, by = v === b[0].v && v !== a[0].v ? b[0] : a[0];
        return out.concat(Object.assign({}, by, { v, text: a[0].text + ' ' + b[0].text, no: a[0].no || b[0].no }));
    }, []);
}

/** The works of paper.js that are of no row, or of several. */
const CODE_OF = { brake_pads: 'pads', brake_discs: 'discs', tyres: 'tyres', drive_oil: 'drive', belt: 'belts' };
const NO_ROW = ['diagnostics', 'software', 'suspension', 'body', 'wash'];
/** Several policies, or vignettes of several countries, run side by side; of the others that end on a day a car has one. */
const WHICH = {
    insurance: [
        ['casco', re('каско|~[kc]as[kc]o')], ['liability', re('осаго|обязательн|гражданск|ответственн|autoodgovorn|obavezn|haftpflicht|liability|third.?party')], ['green', re('зел[её]н\\p{L}* карт|green card|zelen\\p{L}* kart|gr[uü]ne karte')],
        ['accident', re('несчастн|nezgod|unfallversich')], ['help', re('помощ|ассистанс|assist')]
    ],
    vignette: [
        ['si', re('словен|sloven(i|a)')], ['at', re('австри|austri|österreich|asfinag')], ['hu', re('венгр|венгер|hungar|ungarn|mađarsk|matrica')], ['cz', re('чехи|чешск|czech|tschech|češk')], ['sk', re('словак|словац|slovak|slowak')],
        ['ch', re('швейц|swiss|switzerl|schweiz|švajcar')], ['ro', re('румын|roman|rumunij|rovini')], ['bg', re('болгар|bulgar|bugarsk')]
    ]
};
function which(id, paper) {
    const of = WHICH[id], say = (s) => of.filter((x) => x[1].test(s)).map((x) => x[0]), title = of ? say(paper.title || '') : null;
    // (the title first: a policy's lines name what else is in it)
    return !of || title.length ? title : say((paper.items || []).map((x) => x.name).join(' '));
}
const BRAKES = ['pads', 'discs', 'brake_fluid'], PAPERS = ['insurance', 'registration', 'vignette', 'inspection'];

/** The rows of a thing whose place these words give; null: they do not say. */
function placed(what, text) {
    if (what === 'pads' || what === 'discs') return axle(AXLES[what], text);
    if (what === 'tyres') { const s = season(text); return s ? ['tyres_' + s] : null; }
    if (what === 'drive' || what === 'belts') return null;
    return row(what) ? [what] : null;
}

/** The name of the thing can be the work: «развал-схождение». Only a look at it, or a word that it was not done, makes it less. */
function doing(e, text) {
    if (DOING.indexOf(e.what) < 0 || e.no || e.found || e.v === 'advised' || e.v === 'part' || e.v === 'unsure') return e.v;
    if (/подготов|~?к техосмотр/i.test(text)) return 'checked';
    return e.v === 'checked' && e.what !== 'inspection' && /провер|диагност|измер|осмотр|необходим/i.test(text) ? 'checked' : 'done';
}

/** What the title says of a thing: its kind there, or null. one: it is the only work of the paper, so a title without any thing («Проверка») is about it. */
function titled(T, what, one) {
    const l = T.list.filter((e) => e.what === what || (e.what === 'brakes' && (what === 'pads' || what === 'discs')) || (what === 'oil' && e.what === 'oil_filter' && e.v !== 'done') || (what === 'drive' && AXLES.drive.indexOf(e.what) >= 0) || (what === 'belts' && AXLES.belts.indexOf(e.what) >= 0));
    const v = l.reduce((a, e) => strong(a, e.v), null);
    return v !== null ? v : one && !T.list.length && T.bare ? T.bare.v : null;
}
const LESS = ['part', 'advised', 'checked'];
/** Works that are a look themselves. */
const LOOKS = ['inspection', 'diagnostics'];
function weak(title, code) {
    if (REFUND.test(title || '')) return 'checked';
    const v = titled(parse(title || ''), CODE_OF[code] || code, true);
    return LESS.indexOf(v) >= 0 && !(v === 'checked' && LOOKS.indexOf(code) >= 0) ? v : null;
}

/**
 * A cleaned paper (paper.js) -> what it says of the rows. opts.chosen: the owner chose the works of the paper himself: those are done, whatever
 * the lines look like, and nothing else is. opts.spoken: said by voice: the works named are done and a part without its work is bought.
 * A paper is a workshop's when it has a line of work on a car (a delivery is none) or calls itself so. With goods alone it is a purchase, whatever
 * its title is about («Набор для ТО»), but for a mileage on it or a title that begins with a work that is named among its works too. An offer has done nothing, and what was
 * given back is neither bought nor done.
 * -> { work, facts: [{ rows: [id], what, kind, part, sum, set, worn }], balance, works }. what: the key of AMBIGUOUS when a work was done and the paper does
 * not say on which of `rows`, else null; part: the part as written; sum: of its lines; set: the season of a change of wheels; balance: the wheels were
 * balanced; works: how many things were done in all, also those of no row.
 */
function reads(paper, opts) {
    const o = opts || {}, title = paper.title || '', given = (x) => REFUND.test(x.name + ' ' + (x.orig || '')), all = (paper.items || []).filter((x) => !OFF.test(x.name)), lines = all.filter((x) => !given(x));
    const codes = paper.services || [], T = parse(title), offer = OFFER.test(title) && !o.chosen;
    const isGoods = (x) => x.type === 'part' || x.type === 'fluid', said = lines.map((x) => linesOf(x, isGoods(x) && isNum(x.sum) && x.sum > 0));
    const real = lines.some((x, i) => x.type === 'work' && !(EXTRA.test(x.name + ' ' + (x.orig || '')) && !said[i].some((e) => e.v === 'done')));
    if (!o.chosen && (GIVES.test(title) || (REFUND.test(title) && !real))) return { work: false, facts: [], balance: false, works: 0 };
    // named only as given back, or as what another work comes before
    const aside = new Set([].concat(...all.map((x) => [x.name, x.orig || ''].map((s) => (given(x) ? things(s).list : BEFORE.test(s) ? occasions(s).names : []))).map((l) => [].concat(...l))));
    const begins = BEGINS.test(title), works = codes.filter((c) => ['wash', 'diagnostics'].indexOf(c) < 0);
    const work = !offer && (real || (paper.kind !== 'fuel' && (DOC.test(title) || (!SHOP.test(title) &&
        (paper.odo !== null || (lines.some(isGoods) ? paper.kind === 'service' && works.length > 0 && begins : paper.kind !== 'other' || begins))))));
    const fitted = work && !o.spoken, seen = new Map();         // seen: a thing -> its lines
    const coded = new Set(codes.filter((c) => NO_ROW.indexOf(c) < 0).map((c) => CODE_OF[c] || c)), only = codes.filter((c) => c !== 'oil_filter').length === 1;
    const inTitle = (what) => { const v = titled(T, what, only && coded.has(what)); return LESS.indexOf(v) >= 0 ? v : null; };
    const see = (what, e) => { if (!seen.has(what)) seen.set(what, []); seen.get(what).push(e); };
    lines.forEach((x, i) => said[i].forEach((e) => {
        const goods = isGoods(x), plain = goods && (e.v === null || e.v === 'done' || e.v === 'unsure'), t = plain ? inTitle(e.what) : null;
        // a part or a fluid on a workshop's paper was fitted, on a shop's it was bought; a work that only names the thing says nothing by itself
        const kind = plain ? (t === 'part' || t === 'advised' ? t : fitted ? 'done' : 'bought') : doing(e, e.text);
        see(e.what, { x, text: e.text, kind, no: e.no, worn: e.worn, plain, goods, sum: x.sum, name: x.name });
    }));
    // a title alone can say less than a work: «Долив масла». That something was done is said by the works
    if (!lines.length) T.list.forEach((e) => { const v = doing(e, e.text); if (LESS.indexOf(v) >= 0) see(e.what, { x: null, text: e.text, kind: v, no: e.no, worn: e.worn, plain: false, goods: false, sum: null, name: title }); });
    const balance = work && seen.has('balance') && seen.get('balance').some((x) => x.kind === 'done');
    // «масло в муфте или редукторе», «ремень»: the lines may say which one
    ['drive', 'belts'].forEach((k) => { if (coded.has(k) && AXLES[k].some((id) => seen.has(id))) { coded.delete(k); AXLES[k].forEach((id) => { if (seen.has(id)) coded.add(id); }); } });
    if (seen.has('belt') || seen.has('aux_belt')) seen.delete('belts');
    // «смена шин» is the season's change unless there are new ones
    if (seen.has('tyres') && !coded.has('tyres')) seen.set('tyres', seen.get('tyres').filter((x) => x.goods || x.kind !== 'done'));
    const filter = seen.has('oil_filter') || coded.has('oil_filter') ? seen.get('oil_filter') || [] : null;
    const brakes = seen.get('brakes') || [];
    ['oil_filter', 'balance', 'brakes'].forEach((k) => { seen.delete(k); coded.delete(k); });
    if (brakes.length) {
        // «проверка тормозов»: it is about the pads and the discs that have no line of their own
        const mine = BRAKES.filter((k) => coded.has(k) && !seen.has(k));
        (mine.length ? mine : seen.has('pads') ? [] : ['pads']).forEach((k) => { const l = mine.length ? brakes : brakes.filter((x) => x.kind === 'checked' || x.kind === 'advised'); if (l.length) seen.set(k, l); });
    }
    const facts = [], sumOf = (list) => { const l = list.filter((y, i, a) => isNum(y.sum) && a.findIndex((z) => z.x === y.x) === i); return l.length ? Math.round(l.reduce((a, x) => a + x.sum, 0) * 100) / 100 : null; };
    const put = (what, kind, list, rows) => {
        const words = list.map((x) => x.text).join(' '), of = rows || placed(what, words) || placed(what, title), part = list.find((x) => x.goods);
        facts.push({ list, rows: of || AXLES[what], what: of || kind === 'checked' || kind === 'advised' ? null : what, kind, part: part ? part.name : null, sum: sumOf(list), set: what === 'wheel_swap' ? season(words) || season(title) : null, worn: list.some((x) => x.worn) });
    };
    new Set(Array.from(seen.keys()).concat(Array.from(coded))).forEach((what) => {
        if (!row(what) && !AXLES[what]) return;
        const code = coded.has(what), groups = new Map();
        // each place by itself: «передние заменены, задние проверены»
        (seen.get(what) || []).forEach((x) => { const p = placed(what, x.text), k = p ? p.join() : ''; if (!groups.has(k)) groups.set(k, { rows: p, list: [] }); groups.get(k).list.push(x); });
        const kindOf = (g) => {
            // a part on the paper of a work that was refused was not fitted
            const l = g.list.some((x) => x.no) && !g.list.some((x) => !x.plain && x.kind === 'done') ? g.list.filter((x) => !x.plain) : g.list;
            return RANK.find((k) => l.some((x) => x.kind === k)) || null;
        };
        // a line that does not say the place belongs to the only place that the others name, or the only one where something was done
        const near = Array.from(groups.values()).filter((g) => g.rows), did = near.filter((g) => kindOf(g) === 'done'), home = near.length === 1 ? near[0] : did.length === 1 ? did[0] : null;
        if (groups.has('') && home) { home.list = home.list.concat(groups.get('').list); groups.delete(''); }
        if (!groups.size) groups.set('', { rows: null, list: [] });
        groups.forEach((g) => {
            let kind = kindOf(g);
            if (o.chosen) kind = code ? 'done' : kind === 'done' ? 'checked' : kind;
            else if (code && kind === null && aside.has(what) && titled(T, what, false) !== 'done') kind = inTitle(what) || (real ? 'unsure' : null);
            // the works of the paper name it, and no line of it says otherwise; its title may
            else if (code && (kind === null || kind === 'unsure' || (o.spoken && kind === 'bought'))) kind = inTitle(what) || (work || (o.spoken && paper.kind !== 'other' && !SHOP.test(title)) ? 'done' : 'bought');
            if (kind !== null) put(what, kind, g.list, g.rows);
        });
    });
    if (filter) {
        const oil = facts.find((f) => f.rows[0] === 'oil');
        // the filter goes with the oil; alone it is no change of oil
        if (oil) oil.sum = sumOf(oil.list.concat(filter));
        else facts.push({ rows: ['oil'], what: null, kind: !work && !o.spoken ? 'bought' : filter.some((x) => x.kind === 'checked' || x.kind === 'advised') ? 'checked' : 'part', part: filter[0] ? filter[0].name : 'масляный фильтр', sum: sumOf(filter), set: null, worn: false });
    }
    if (paper.kind === 'insurance' || paper.kind === 'road') {
        // the paper is the thing itself; its title says which
        const what = things(title).list.find((k) => PAPERS.indexOf(k) >= 0);
        if (what && !offer && !facts.some((f) => f.rows[0] === what)) facts.push({ rows: [what], what: null, kind: 'done', part: title, sum: paper.total, set: null, worn: false });
    }
    // which policy it is stands in the title
    facts.forEach((f) => { if (WHICH[f.rows[0]] && f.part === null && title) f.part = title; });
    facts.forEach((f) => {
        if (offer && f.kind !== 'checked') { f.kind = 'advised'; if (f.what) f.what = null; }
        if (PAPERS.indexOf(f.rows[0]) >= 0 && f.rows[0] !== 'inspection' && f.kind === 'bought') f.kind = 'done';
    });
    return {
        work, facts: facts.map((f) => ({ rows: f.rows, what: f.what, kind: f.kind, part: f.part, sum: isNum(f.sum) ? f.sum : null, set: f.set || null, worn: !!f.worn })), balance,
        works: facts.filter((f) => f.kind === 'done' || f.kind === 'part').length + codes.filter((c) => c === 'suspension' || c === 'body').length
    };
}

/* ---------------- BMW's list of services ---------------- */

/**
 * BMW's titles come in English for a car that speaks Russian (seen on one car: id 32, «Statutory vehicle inspection»). The row is taken by
 * the title, the id is kept: it is a number that no public paper of BMW explains, so only the one that was seen stands by itself.
 */
const BMW_TITLES = [
    ['inspection', /statutory|vehicle inspection|§/i], ['vehicle_check', /vehicle check/i], ['oil', /engine oil|^oil/i], ['brake_fluid', /brake fluid/i],
    ['pads_front', /front.*(brake|pad)|(brake|pad).*front/i], ['pads_rear', /rear.*(brake|pad)|(brake|pad).*rear/i]
];
const BMW_IDS = Object.freeze({ 32: 'inspection' });
const STATUS = ['OK', 'PENDING', 'OVERDUE'];
const YM_RE = /^(20\d\d)-(0[1-9]|1[0-2])$/, LEFT_RE = /^(-?\d{1,6})(?:[.,]\d+)? ?(km|mi|KILOMETERS|MILES)?$/i;

/** BMW's value (a JSON string, a list) -> what is kept of each entry: { id: BMW's number | null, code: our row | null, ym: YYYYMM | null, km: left | null, status }. No text. */
function cbsOf(text) {
    let list = null;
    try { list = typeof text === 'string' && text.length <= 16384 ? JSON.parse(text) : null; } catch (e) { return []; }
    const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
    return (Array.isArray(list) ? list : []).slice(0, 40).map((e) => {
        if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
        const id = Number.isSafeInteger(own(e, 'id')) && e.id >= 0 && e.id <= 9999 ? e.id : null, title = typeof own(e, 'title') === 'string' ? e.title.slice(0, 80) : '';
        const by = BMW_TITLES.find((t) => t[1].test(title)), m = typeof own(e, 'date') === 'string' ? YM_RE.exec(e.date) : null;
        const raw = own(e, 'unitOfLengthRemaining'), l = LEFT_RE.exec(typeof raw === 'number' ? String(Math.round(raw)) : typeof raw === 'string' ? raw.trim() : '');
        const km = l ? Math.round(Number(l[1]) * (l[2] && /^mi/i.test(l[2]) ? 1.609344 : 1)) : null;
        const code = by ? by[0] : id !== null && BMW_IDS[id] ? BMW_IDS[id] : null, status = typeof own(e, 'status') === 'string' ? e.status.toUpperCase() : null;
        const x = { id, code, ym: m ? Number(m[1]) * 100 + Number(m[2]) : null, km, status: STATUS.indexOf(status) >= 0 ? status : null };
        return x.id === null && x.code === null ? null : x;
    }).filter(Boolean);
}

module.exports = { GROUPS, ROWS, AMBIGUOUS, row, fits, usual, reads, weak, which, parse, cbsOf, BMW_IDS };
