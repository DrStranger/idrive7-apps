'use strict';
/**
 * me.js - how the helper talks to a person and what it remembers of him (server/VOICE.md; the app's «Ещё › Что я о вас помню»): the tone,
 * «Подстраиваться под меня», the question about the tone that is asked once, at most 12 short lines. Pure functions over a state: the
 * receiver keeps it in one file of that person's own and is the only one that writes it. tg/say.js asks and answers by it.
 *
 *   const Me = require('./me');
 *   let me = Me.clean(json, now)              a state out of its file, everything looked at again; anything else than a state: a new one
 *   Me.shape(me)                              the answer of GET and POST /api/app/v1/me: { tone, adapt, may, lines: [{ id, text }] }
 *   Me.change(me, body)                       a POST: { state } or { bad: 'tone' | 'adapt' | 'forget' | null }
 *   Me.sayOf(body, now)                       a POST /api/app/v1/say: { say: { id, text, at, tz } } or { bad: the field | null }
 *   Me.learn(me, heard, { now, day, id })     after a thing said (heard: say.js's outcome; id: the phone's id of it, the second time nothing is learnt):
 *                                             { state, did, text }. did: null (nothing), 'added',
 *                                             'known', 'dropped', 'noted' (seen for the first time), or why not: 'off', 'full', 'today', 'refused',
 *                                             'nothing', 'apart' (a price or a currency in one breath with a record); text: the words for him when he had asked for it in plain words, else null
 *   Me.voice(me)                              { you: 'вы' | 'ты', jokes, swear, short }: how to answer him now
 *   Me.told(me)                               [{ no, id, text }]: the lines that go along to Claude; none when he has switched adapting off
 *   Me.currency(me)                           the usual currency that he told of, or null
 *   Me.entry(raw)                             a line as Claude offers it -> as it is kept, or null: no line at all, or one that may not be there
 *   Me.refused(text, { swear, memory })       the first kind of thing in a text that may not be there, or null
 *   Me.person(text)                           is a company's name rather a person's: a first name that is a word too, or a surname, with no word of a company beside it
 *   Me.fold(word)                             a word as it sounds, whatever letters it is written in: «Shell» and «Шелл» are one
 *
 * A line is not a text of Claude's: it is a kind with a few checked values, and textOf() makes the words. So nothing can stand there that has no
 * kind: talk (how to talk to him), word (a word of his: a sum or a kind of place), currency, place (the usual wash, ...), price, car
 * (how he calls it). The three values that are free words (the word, the place's name, the car's) are short, plain and looked through for people, love
 * life, health, politics, religion, addresses, other money, swearing (REFUSED below, and the rude ones in tg/say_tone.json).
 *
 * The state: { v, tone, adapt, asked: null | 'due' | 'done', loose: how often he spoke loosely, lines: [{ id, at, kind, ... }], grown: the last day
 * that the list grew on, ids: the things said that were learnt from, salt, seen: [{ h, n, at }] }. seen: what was said once and is no line yet, as a salted hash of the checked values: no word of
 * his is there. n 0: a line that he deleted; it comes back only when he asks for it.
 */
const crypto = require('crypto');
const Paper = require('./paper');
const Price = require('./fuel_price');
const RUDE = require('../tg/say_tone.json');

const TONES = ['calm', 'own', 'mate'];
const MAX = Object.freeze({ lines: 12, text: 80, word: 20, name: 30, car: 20, seen: 60, ids: 40, say: 1000 });
const DAY = 86400000, SEEN_DAYS = 90, LATE_DAYS = 31;
const ID_RE = /^[0-9a-f]{32}$/, LINE_RE = /^[0-9a-f]{12}$/, DAY_RE = /^\d{4}-\d\d-\d\d$/;
/** What a word of his, a usual place or a usual price can be about. */
const SUBJECT = Object.freeze({
    wash: 'мойка', cleaning: 'химчистка', workshop: 'сервис', tyres: 'шиномонтаж', station: 'заправка', parking: 'парковка', toll: 'платная дорога', shop: 'магазин запчастей'
});
/** How to talk to him: [the slot (two of one slot exclude each other), the words of the line]. */
const MANNER = Object.freeze({
    short: ['length', 'Отвечать коротко'], jokes: ['jokes', 'Можно шутить'], no_jokes: ['jokes', 'Без шуток'],
    informal: ['you', 'Обращаться на «ты»'], formal: ['you', 'Обращаться на «вы»'], no_swearing: ['swear', 'Без мата']
});
const KINDS = ['talk', 'word', 'currency', 'place', 'price', 'car'];
const isNum = (v) => typeof v === 'number' && isFinite(v);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

/* ---------------- what may not be there ---------------- */

/** First names as they are spoken: with any ending of theirs, or as they stand. Not here: those that are a thing of a car or an everyday word too (Света, Вера, Лада, Марк). */
const FEM = 'маш|даш|саш|наташ|глаш|кать|ань|тан|тань|юл|юль|оль|гал|зо|насть|наст|ан|кат|ол|инн|анн|нин|зин|ир|алл|рит|вик|лид|раис|жен|кир|ник|алин|полин|марин|ирин|карин|кристин|регин|эльвир|тамар|ларис|диан|милан|елен|алис|олес|лар|соф|серег|лех|тох|миш|паш|гош|гриш|леш|дим|вов|юр|стеш|ром|никит|вас|ван|кол|пет|вит|кост|тол|фед|жор|леньк|сав';
const MASC = 'иван|олег|антон|артем|артур|борис|виктор|вадим|руслан|степан|тимур|филипп|эдуард|станислав|владислав|ярослав|вячеслав|владимир|михаил|даниил|кирилл|константин|мартин|рустам|тигран|ашот|хасан|ахмед|магомед|милош|душан|драган|горан|зоран|ненад|стефан|йован|макс|максим|стас|влад|денис|глеб|богдан|герман|роберт';
const NAMES = [
    '(?:' + FEM + ')(?:а|я|ы|и|е|у|ю|ой|ей)$', '(?:' + MASC + ')(?:|а|у|ом|е)$',
    'кат(?:юх|юш|ьк|ерин)', 'маш(?:к|ут|ул)', 'марус', 'мари(?:я|и|ю|ей|н[ауыеой]+)$', 'даш(?:к|ут|ул)', 'дарь[яиюей]', 'саш(?:к|ул)', 'сан(?:я|ю|ьк|ек$)', 'алексан', 'алексе[йяюе]', 'светлан', 'светк[аиуе]', 'светик',
    'надьк', 'надюш', 'людмил', 'люськ', 'люсь?[яюие]$', 'любаш', 'любк', 'лен(?:к[аиуе]|очк|а$|у$|е$|ой$)', 'ол(?:ьг|ьк|еньк)', 'ир(?:к[аиуе]$|иш|очк)', 'юльк', 'юлиан', 'гальк', 'таньк', 'танюш', 'наталь', 'наташк', 'настюх', 'настен', 'анастас',
    'аньк', 'анют', 'анечк', 'софь', 'сонь?к', 'сон[яю]$', 'викус', 'викул', 'виктори', 'ксени', 'ксюш', 'ксюх', 'женьк', 'евгени', 'серг(?:ей|ея|ею|еем|ее)$', 'сереж', 'сереньк', 'лешк', 'димк', 'димон', 'димас', 'дмитри', 'мишк[аиуе]', 'мишан', 'михалыч',
    'ваньк', 'ванечк', 'иваныч', 'васил', 'васьк', 'петьк', 'петрух', 'петрович', 'петр(?:$|а$|у$|ом$)', 'кольк', 'колян', 'никола[йяюе]', 'толик', 'толян', 'анатоли', 'вовк', 'вован', 'вовчик', 'владик', 'славик', 'игор[ьяюе]', 'андре[йяюе]', 'андрюх', 'андрюш',
    'антох', 'валер[аыеуик]', 'валерк', 'валент', 'витал', 'витьк', 'витек$', 'вадик', 'григори', 'гришк', 'денчик', 'дениск', 'егор', 'геннади', 'гена$', 'генк', 'иль(?:я|и|ю|е|ей|юх|юш)$', 'кирюх', 'кирил', 'костян', 'костик', 'макси(?:к|мк)', 'матве[йяюе]', 'никитос',
    'пашк', 'пав(?:ел|л[ауе]|лик|лом)$', 'ромк', 'ромаш?к[аеу]$', 'стасик', 'тимох', 'тимоф', 'федор', 'федьк', 'эдик', 'юрк', 'юри[йяюе]', 'юрец', 'лев(?:к|чик)', 'арс(?:ен|лан)', 'гульнар', 'гульн', 'айгул', 'алсу$', 'марко$', 'никола$',
    'снежан', 'зориц', 'мирослав', 'арин(?:а|ы|е|у|ой)$', 'карен(?:$|а$|у$)', 'василис', 'милиц(?:а|ы|у|ей)$', 'иванк[аиуе]$', 'бранк[аиуео]$', 'душиц', 'радмил', 'радослав', 'радован', 'слобод', 'небойш', 'предраг', 'миодраг', 'звездан', 'мирьян', 'любиц', 'гордан', 'боян(?:$|а$|у$|ы$)', 'деян', 'младен(?!е?ц)', 'саня$', 'весн(?:ой)$',
    'марь(?:я|и|е|ю)$', 'эмм[аыеу]$', 'эмили', 'лил(?:я|и|е|ю|ей)$', 'лили(?:я|ю|ей)$', 'лен[яи]$', 'лену?си', 'элин(?:а|ы|е|у)$', 'элл[аыеу]$', 'эльмир', 'эльвин', 'ев(?:а|ы|е|у|ой)$', 'есени', 'злат[аыуе]$', 'инг(?:а|у|е|ой)$', 'инесс', 'камил[аыеу]$', 'катрин', 'майя$', 'майе$', 'нелл[ияю]', 'сабин', 'самир', 'саид', 'таис', 'ульян',
    'фаин', 'фатим', 'ян(?:а|ы|е|у|ой)$', 'янк[аиуе]$', 'люд(?:а|ы|е|у|ой)$', 'люд[ко]?к[аиуе]$', 'клав[аыеу]$', 'лолит', 'ангелин', 'анжел', 'варвар', 'варь?[кюе]', 'вероник', 'галин', 'дин[аыеу]$', 'залин', 'зар(?:а|ин[аыеу])$', 'изабел', 'капитолин', 'лиан[аыеу]$', 'лиз(?:а|ы|е|у|ой|к[аиуе])$', 'мадин', 'мил[аыеу]$', 'олив(?:и[яию])$', 'поли(?:на|нк)',
    'станислав', 'стеф(?:а|ани)', 'таськ?', 'том(?:а|ы|е|у|к[аиуе])$', 'альберт', 'аркади', 'армен', 'афанас', 'ахмет', 'бор(?:я|и|е|ю|ей)$', 'борьк', 'вениамин', 'всеволод', 'гарик', 'георги', 'гурген', 'давид', 'демид', 'демьян', 'захар(?:$|а$|у$|ом$)', 'игнат', 'кузьм', 'леонид', 'мирон(?:$|а$|у$|ыч)', 'мурат', 'назар', 'прохор', 'рашид', 'ринат',
    'родион', 'рост(?:ик$|ислав)', 'савели', 'святослав', 'семен(?:$|а$|у$|ом$|ыч)', 'сем[аы]$', 'тарас(?:$|а$|у$|ом$|ик)', 'трофим', 'фарид', 'фарух', 'шамил', 'эльдар', 'эмин', 'эрик', 'юсуф', 'яков(?:$|а$|у$|л)', 'срдян', 'сърджан', 'срджан', 'милован', 'живк[ои]', 'раде$', 'стеван', 'урош', 'немань', 'лазар(?:$|а$|у$|ь)'
];
/** The same in Latin letters: a Serbian sentence, or one that the recogniser took for one. In the name of a company they may stand («Auto Marko»). */
const LATIN = /^(?:ale(?:ks|x)and|alekse|alexe[iy]|an(?:a|ja|na|ya|ita)$|andre[ijy]|anton(?:$|i|a$)|arina$|biljan|bojan|boris$|branislav|brank[ao]|danijel|daniela|darj|dar[iy]a$|dejan|diana$|d[ij]?mitr|dragan|dragic|dragoslav|drazen|dusan|dusic|ekaterin|elena|evgen|filip$|goran|gordan|igor$|ilij[ae]|ilya$|irin|ivan(?:$|a$|k)|jasmin|jasn|jelen|jovan|julij|juli?a$|katarin|kat[jy]a|katin|kristin|ksen[ij]|lazar$|lena$|luka$|ljilj|ljub|maj[ae]$|mari(?:ja|a|ya|je)$|marin[ae]$|mark[oa]$|masha|mihail|mikhail|milan[ae]?$|milen|milic|milivoj|miljan|milos|miodrag|mirjan|miroslav|mladen|nadezd|natal|natas|nebojs|nemanj|nenad|nikol[aei]|oleg$|olga|olja|olya|pav(?:el|le)$|petar$|petr[aeo]?$|predrag|radmil|radoslav|radovan|sanja$|sas(?:a|e|h|k)|serge[jy]|slavic|slavk|slobodan|snezan|sonj|srdjan|stefan|stevan|svetlan|tamar[ae]$|tanj[ae]|tany|tatjan|tatiana|teodor|tijan|uros|vanj[ae]|vanya|vasil|vesn|viktor|vladan|vladimir|vojislav|yulia|yana$|zeljk|zoran|zoric)/;
/** First names that are a thing of a car, a word or a brand too: in a sentence nobody can tell, as the name of a place they are refused. */
const BOTH = /^(?:свет(?:а|ы|е|у|ой)|вер(?:а|ы|е|у|ой)|лад(?:а|ы|е|у|ой)|рад(?:а|ы|е|у|ой)|марк(?:|а|у|ом)|надежд[аыеу]|любов(?:ь|и|ью)|роман(?:|а|у|ом)|слав(?:а|ы|е|у|ой)|весн(?:а|ы|е|у)|роз(?:а|ы|е|у)|мая|май[яе]|клим|март|vera|vesna|rada|lada|roman|mark|rosa|david|daniel)$/;
/** A surname by its end. */
const SURNAME = /^(?:[а-я]{3,}(?:ов|ев|ова|ева|овым|евым|ову|еву|ский|цкий|ская|цкая|ского|ской|ович|евич|енко|чук|ич|ин|ина|иной|иным|ян|дзе|швили)|[a-z]{3,}(?:ovi[c]?|evi[c]?|i[cn]i[c]?|[^aeiou]ic|ski|sky|skaya|ov|ev|ova|eva|enko))$/;
/** A word that only a company has. */
const COMPANY = /^(?:авто|шин|мойк|сервис|служб|центр|цех|мастерск|станци|сто$|ооо$|зао$|ип$|магазин|маркет|запчаст|детал|гараж$|паркинг|парков|заправ|азс$|азк$|нефт|петрол|ойл|мотор|гум|колес|диск|auto|servis|service|center|centar|garage|garaz|moto|gum|vulkan|perionic|praonic|wash|shop|market|parts|parking|petrol|oil|doo$|bmw|бмв)/;
const PEOPLE = [
    'жен(?:а|ы|е|у|ой)$', 'женуш', 'женщин', 'муж(?:$|а$|у$|ем$|ик|чин)', 'девушк', 'девчон', 'девк', 'девоч', 'подруг', 'подруж', 'друг(?:$|а$|у$|ом$)', 'друз', 'приятел', 'бывш(?:ая|ей|ую|ий|его|ему|им)$', 'тещ', 'тест[ьяю]$', 'тестем$', 'свекр', 'зят[ьяюе]', 'невест',
    'мам(?:а|ы|е|у|ой|к)', 'пап(?:а|ы|у|ой)$', 'отец$', 'отц(?:а|у|ом)$', 'мать$', 'матер[иь]', 'брат(?:$|а$|у$|ом$|ья|ьев)', 'сестр', 'сестренк', 'сын(?:$|а$|у$|ом$|ок)', 'доч(?:ь|к|ер)', 'дет(?:и|ей|ям)$', 'ребен', 'сосед(?!н)', 'коллег', 'начальни',
    'попутчи', 'пассажирк', 'пассажир(?:ы|ов|ам|ами)$', 'клиент', 'студент', 'пар(?:ень|ня|ню|нем|ни|ней|нишк|нишу)$', 'пацан', 'тет(?:я|и|е|ю|ей|к[аиуе]|ушк)$', 'дяд', 'дед(?:$|а$|у$|ом$|ушк|ул)', 'шеф(?:$|а$|у$|ом$|ов)', 'босс(?:$|а$|у$|ом$)', 'массажист', 'дам(?:а|ы|е|у|ой|очк[аиуе])$', 'гост(?:и|ей|ям|я|ь|ями)$', 'кум(?:$|а$|у$|ом$|овь)', 'внук', 'внуч', 'племянни',
    'крестн', 'однокласс', 'однокурс', 'парикмахер', 'официант', 'секретарш', 'медсестр', 'няня$', 'няню$', 'малыш', 'младенц', 'младенец', 'старик', 'старуш', 'бабк', 'бабул', 'чувак', 'кореш', 'братан', 'братв', 'напарни', 'сотрудни', 'директор', 'знаком(?:ый|ая|ой|ую|ого|ому|ым)$', 'незнаком', 'кого$', 'кем$', 'подвез', 'супруг', 'родител', 'родствен', 'хозя[ий]', 'блондин', 'брюнет', 'красотк', 'zena$', 'zen[ue]$', 'devojk', 'drugaric', 'prijatelj', 'komsij',
    'баб(?:а|ы|е|у|ой|к)', 'телк', 'телоч', 'чувих', 'любим(?:ая|ой|ую|ый)$'
];
const HEALTH = [
    'болезн', 'боле(?:л|ет|ю)', 'больн', 'врач', 'доктор', 'аптек', 'таблет', 'лекарств', 'диагноз', 'рак(?:$|а$|ом$)', 'диабет', 'инсулин', 'беремен', 'аборт', 'депресс', 'психиатр', 'психолог', 'вич$', 'спид$', 'операци[юи]$', 'наркот', 'наркоман', 'алкогол', 'алкаш', 'похмель', 'запо(?:й|е|я)$', 'инвалид', 'тошн', 'рвот', 'блев', 'клиник', 'поликлин', 'онколог', 'роддом', 'госпитал', 'терап', 'стоматолог', 'травмпункт', 'медицин', 'медцентр', 'гинеколог', 'уролог', 'рентген', 'реанимац', 'хирург', 'лечен', 'лечит', 'лечеб', 'лечу$', 'наркош', 'туберкул', 'инфаркт', 'инсульт', 'гепатит', 'кров(?:ь|и|ью)$', 'моч(?:а|и|у|ой)$', 'фекал', 'какашк', 'описал(?:ся|ась)$', 'обкакал', 'укача', 'родил(?:а|ась)$', 'klinik', 'bolnic'
];
const POLITICS = [
    'путин', 'зеленск', 'вучич', 'трамп', 'байден', 'полити', 'войн', 'санкци', 'митинг', 'оппозици', 'президент', 'депутат', 'выбор(?:ы|ах|ам)$', 'фашист', 'нацист', 'коммунист', 'либерал', 'навальн', 'единорос', 'кпрф$', 'лдпр$'
];
const RELIGION = ['церк', 'церков', 'мечет', 'молит', 'коран', 'библи', 'христиан', 'мусульман', 'иуде', 'евре', 'правосл', 'католи', 'ислам', 'аллах', 'иисус', 'исус', 'будд', 'священник', 'храм(?:$|а$|у$|ом$|е$)', 'монастыр', 'часовн', 'синагог', 'собор(?:$|а$|у$|ом$|е$)', 'бог(?:$|а$|у$|ом$)', 'грех(?:$|а$|и$)'];
const ADDRESS = ['ул$', 'улиц', 'проспект', 'переул', 'бульвар', 'шоссе', 'булевар', 'набережн', 'кнез', 'трг$', 'подъезд', 'квартир', 'этаж', 'домофон', 'адрес'];
const MONEY = ['зарплат', 'кредит', 'ипотек', 'долг(?:$|а$|и$|у$|ов$)', 'должн(?:ик|а$|ен$)', 'займ', 'заем', 'вклад', 'крипт', 'биткоин', 'накоплен', 'алимент', 'наследств', 'пенси'];

/** What only the memory may not hold: these words can be of a car too («Форд Эскорт», «партия масла», «развод колёс»). */
const PRIVATE = ['массаж', 'казино', 'ставк[аиу]$', 'ставок$', 'букмек', 'покер', 'парти(?:я|и|ю|ей)$', 'развод(?:$|а$|у$|ом$|е$)', 'любов', 'любим', 'эскорт', 'саун', 'суд(?:$|а$|у$|ом$)', 'полици', 'милици', 'тюрьм', 'адвокат', 'кладбищ', 'пьян', 'пьюн', 'бух(?:л|ну|ал|ой)', 'трезв', 'толст', 'жирн', 'дур(?:а|ы|у|ак|ой|очк)', 'урод', 'страшн', 'старух', 'малолет', 'школ', 'сад(?:ик|ика)$', 'дом(?:$|а$|у$|ом$|е$|ой$)', 'дач', 'работ[аеуы]$', 'офис'];

const one = (list) => new RegExp('^(?:' + list.join('|') + ')');
/** [kind, the pattern of a word, only in the memory]. */
const REFUSED = [
    ['slur', one(RUDE.slur)], ['intimate', one(RUDE.intimate)], ['swear', one(RUDE.swear)], ['name', one(NAMES)], ['person', one(PEOPLE)],
    ['health', one(HEALTH)], ['politics', one(POLITICS)], ['religion', one(RELIGION)], ['address', one(ADDRESS)], ['money', one(MONEY), true], ['private', one(PRIVATE), true]
];
/** Serbian letters, both kinds, by ours; and Latin ones with a sign over them without it. */
const SERBIAN = { ј: 'й', љ: 'ль', њ: 'нь', ћ: 'ч', ђ: 'дж', џ: 'дж', đ: 'dj', ß: 'ss', ł: 'l', ø: 'o' };
const flat = (s) => String(s).toLowerCase().replace(/ё/g, 'е').replace(/[јљњћђџđßłø]/g, (c) => SERBIAN[c]).replace(/[\u00e0-\u024f]/g, (c) => c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
/** The words of a text as the patterns have them. */
const tokens = (s) => flat(s).split(/[^a-zа-я0-9*]+/).filter(Boolean);
const PAIRS = { shch: 'щ', sch: 'ш', sh: 'ш', ch: 'ч', zh: 'ж', kh: 'х', ph: 'ф', ck: 'к', ts: 'ц', dj: 'дж', ya: 'я', ja: 'я', yu: 'ю', ju: 'ю', yo: 'е', jo: 'йо', ye: 'е', je: 'е', lj: 'ль', nj: 'нь' };
const LETTER = { a: 'а', b: 'б', c: 'к', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'х', i: 'и', j: 'й', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'к', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', w: 'в', x: 'кс', y: 'и', z: 'з' };
const ALIKE = { a: 'а', c: 'с', e: 'е', o: 'о', p: 'р', x: 'х', y: 'у', k: 'к', m: 'м', t: 'т', h: 'н', b: 'в' };
/** A Latin word in our letters; one with letters of both kinds is ours, with some that look alike. */
function ours(x) {
    if (!/[a-z]/.test(x)) return x;
    if (/[а-я]/.test(x)) return x.replace(/[a-z]/g, (c) => ALIKE[c] || c);
    return x.replace(/shch|sch|sh|ch|zh|kh|ph|ck|ts|dj|y[auoe]|j[aeuo]|lj|nj/g, (c) => PAIRS[c]).replace(/[a-z]/g, (c) => LETTER[c]);
}
const fold = (x) => ours(flat(x)).replace(/э/g, 'е').replace(/й/g, 'и').replace(/ц/g, 'к').replace(/ь|ъ/g, '').replace(/(.)\1+/g, '$1');
/** Brands that only sound like it. */
const BRAND = /^(?:ebay|eberspa|huile|huawei|webasto|here$|job)/;

function person(text) {
    const w = tokens(text);
    return w.some((x) => BOTH.test(x) || LATIN.test(x) || SURNAME.test(x)) && !w.some((x) => COMPANY.test(x));
}

function refused(text, o) {
    const said = tokens(text), names = said.map((x) => (/[а-я]/.test(x) ? ours(x) : x)), w = names.concat(said.filter((x) => /^[a-z0-9*]*[a-z]/.test(x) && !/[а-я]/.test(x) && !BRAND.test(x)).map(ours)), swear = !!o && o.swear === true, memory = !!o && o.memory === true;
    if (/\*/.test(String(text))) return 'mask';                          // a word that the phone has hidden: nobody knows for certain which
    const hit = REFUSED.find(([kind, re, only]) => !(kind === 'swear' && swear) && !(only && !memory) && (kind === 'name' ? names : w).some((x) => re.test(x)));
    return hit ? hit[0] : said.some((x) => LATIN.test(x)) && !said.some((x) => COMPANY.test(x)) ? 'name' : null;
}

/* ---------------- a line ---------------- */

/** A free word of a line: a few plain words, nothing that could be a number of something, nothing refused. */
function free(v, max, most) {
    const s = Paper.line(v, max + 1);
    if (s === null || Array.from(s).length > max || !/^[\p{L}\d .&'’+-]+$/u.test(s) || !/\p{L}{2}/u.test(s)) return null;
    return s.split(' ').length <= most && !/\d{3}|\d[ .-]*\d[ .-]*\d/.test(s) && refused(s, { memory: true }) === null ? s : null;
}
const curOf = (v) => { const c = typeof v === 'string' ? v.trim().toUpperCase() : ''; return Price.CURRENCIES.indexOf(c) >= 0 ? c : null; };
const code = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');
const sumOf = (v) => (isNum(v) && v >= 0.01 && v < Price.MAX ? Math.round(v * 100) / 100 : null);

/** raw: { kind, manner, word, subject, amount, currency }, Claude's or a line of our own file. */
function entry(raw) {
    if (!isObj(raw)) return null;
    const kind = code(raw.kind), manner = code(raw.manner), subject = has(SUBJECT, code(raw.subject)) ? code(raw.subject) : null, amount = sumOf(raw.amount), currency = curOf(raw.currency);
    let e = null, word = null;
    if (kind === 'talk') e = has(MANNER, manner) ? { kind, manner } : null;
    else if (kind === 'word') {
        word = free(raw.word, MAX.word, 2);
        e = word === null || (amount === null && !subject) ? null : amount !== null ? { kind, word: word.toLowerCase(), amount, currency } : { kind, word: word.toLowerCase(), subject };
    } else if (kind === 'currency') e = currency ? { kind, currency } : null;
    else if (kind === 'place') { word = free(raw.word, MAX.name, 4); e = word && !person(word) && !HOUSE.test(word) && subject ? { kind, subject, word } : null; }
    else if (kind === 'price') e = subject && amount !== null ? { kind, subject, amount, currency } : null;
    else if (kind === 'car') { word = free(raw.word, MAX.car, 2); e = word && !person(word) ? { kind, word } : null; }
    return e && Array.from(textOf(e)).length <= MAX.text ? e : null;
}

/** A street and its house. */
const HOUSE = /\p{L}{3,}[ ,]+(?:д[. ]*)?\d{1,3} ?\p{L}?$/u;

const amountText = (e) => (e.currency ? Price.exact(e.amount, e.currency) : Price.exact(e.amount, '').trim());
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** The line as he reads it, and as Claude gets it. */
function textOf(e) {
    if (e.kind === 'talk') return MANNER[e.manner][1];
    if (e.kind === 'word') return '«' + e.word + '» = ' + (e.subject ? SUBJECT[e.subject] : amountText(e));
    if (e.kind === 'currency') return 'Обычная валюта: ' + e.currency;
    if (e.kind === 'place') return cap(SUBJECT[e.subject]) + ': обычно ' + e.word;
    if (e.kind === 'price') return cap(SUBJECT[e.subject]) + ': обычно ' + amountText(e);
    return 'Машину зовёт «' + e.word + '»';
}
/** Two lines of one slot cannot both be true: the newer one takes the place. */
const slotOf = (e) => (e.kind === 'talk' ? 'talk ' + MANNER[e.manner][0] : e.kind === 'word' ? 'word ' + e.word : e.kind === 'place' || e.kind === 'price' ? e.kind + ' ' + e.subject : e.kind);

/* ---------------- the state ---------------- */

const fresh = () => ({ v: 1, tone: 'calm', adapt: true, asked: null, loose: 0, lines: [], grown: null, ids: [], salt: crypto.randomBytes(8).toString('hex'), seen: [] });

function clean(raw, now) {
    const s = fresh();
    if (!isObj(raw) || raw.v !== 1) return s;
    const at = (v) => (isNum(v) && v > 0 && v <= now + DAY ? v : now);
    if (TONES.indexOf(raw.tone) >= 0) s.tone = raw.tone;
    s.adapt = raw.adapt !== false;
    s.asked = raw.asked === 'due' || raw.asked === 'done' ? raw.asked : null;
    s.loose = Number.isInteger(raw.loose) && raw.loose > 0 ? Math.min(raw.loose, 9) : 0;
    s.grown = typeof raw.grown === 'string' && DAY_RE.test(raw.grown) ? raw.grown : null;
    s.ids = (Array.isArray(raw.ids) ? raw.ids : []).filter((x) => typeof x === 'string' && ID_RE.test(x)).slice(-MAX.ids);
    if (typeof raw.salt === 'string' && /^[0-9a-f]{16}$/.test(raw.salt)) s.salt = raw.salt;
    (Array.isArray(raw.lines) ? raw.lines : []).slice(0, 100).forEach((x) => {
        const e = entry(x);
        if (e && typeof x.id === 'string' && LINE_RE.test(x.id) && !s.lines.some((y) => y.id === x.id || slotOf(y) === slotOf(e))) s.lines.push(Object.assign({ id: x.id, at: at(x.at) }, e));
    });
    s.lines = s.lines.slice(-MAX.lines);
    s.seen = (Array.isArray(raw.seen) ? raw.seen : []).filter((x) => isObj(x) && /^[0-9a-f]{16}$/.test(x.h) && (x.n === 0 || x.n === 1) && isNum(x.at) && now - x.at <= SEEN_DAYS * DAY).slice(-MAX.seen).map((x) => ({ h: x.h, n: x.n, at: at(x.at) }));
    return s;
}

/** The question is due: said out loud only in the calm tone, which nobody has chosen himself, and never while he does not want to be adapted to. */
const mayAsk = (s) => s.tone === 'calm' && s.adapt && s.asked === 'due';
const shape = (s) => ({ tone: s.tone, adapt: s.adapt, may: mayAsk(s) ? 'ask' : null, lines: s.lines.map((x) => ({ id: x.id, text: textOf(x) })) });

const hash = (s, e) => crypto.createHash('sha256').update(s.salt + '\n' + slotOf(e) + '\n' + textOf(e)).digest('hex').slice(0, 16);
/** What he deleted comes back only when he asks for it. */
const denied = (s, gone, now) => s.seen.filter((x) => !gone.some((e) => hash(s, e) === x.h)).concat(gone.map((e) => ({ h: hash(s, e), n: 0, at: now }))).slice(-MAX.seen);

/** now: ms, for what he deleted. */
function change(s, body, now) {
    const keys = isObj(body) ? Object.keys(body) : [], next = Object.assign({}, s), t = isNum(now) ? now : Date.now();
    if (!keys.length) return { bad: null };
    for (const k of keys) {
        const v = body[k];
        if (k === 'tone') {
            if (TONES.indexOf(v) < 0) return { bad: k };
            // any choice is the answer to the question too: it is never put again
            next.tone = v;
            next.asked = 'done';
        } else if (k === 'adapt') {
            if (typeof v !== 'boolean') return { bad: k };
            next.adapt = v;
            if (!v) next.seen = next.seen.filter((x) => x.n === 0);
        } else if (k === 'forget') {
            if (v === 'all') { next.lines = []; next.seen = []; next.loose = 0; continue; }
            if (!Array.isArray(v) || v.length > 100 || v.some((x) => typeof x !== 'string' || x.length > 40)) return { bad: k };
            const gone = next.lines.filter((x) => v.indexOf(x.id) >= 0);
            next.seen = denied(next, gone, t);
            next.lines = next.lines.filter((x) => gone.indexOf(x) < 0);
        } else return { bad: null };
    }
    return { state: next };
}

const zone = (tz) => { try { return typeof tz === 'string' && tz.length <= 64 && /^[A-Za-z0-9_+/-]+$/.test(tz) && !!new Intl.DateTimeFormat('en-CA', { timeZone: tz }); } catch (e) { return false; } };

/** The words stay as they were said: only made one line. A clock that is wrong is not a reason to lose them: `at` is then now. */
function sayOf(body, now) {
    if (!isObj(body)) return { bad: null };
    if (typeof body.id !== 'string' || !ID_RE.test(body.id)) return { bad: 'id' };
    if (typeof body.text !== 'string' || body.text.length > MAX.say) return { bad: 'text' };
    const text = body.text.toWellFormed().replace(/[\p{Cc}\p{Cf}\p{Z}\s]+/gu, ' ').trim();
    if (!/[\p{L}\d]/u.test(text)) return { bad: 'text' };
    if (!isNum(body.at)) return { bad: 'at' };
    if (!zone(body.tz)) return { bad: 'tz' };
    return { say: { id: body.id, text, at: body.at <= now && now - body.at <= LATE_DAYS * DAY ? Math.round(body.at) : now, tz: body.tz } };
}

/* ---------------- how to talk, and what to keep ---------------- */

function voice(s) {
    const line = (m) => s.adapt && s.lines.some((x) => x.kind === 'talk' && x.manner === m), own = s.tone !== 'calm';
    return {
        you: line('formal') ? 'вы' : own || line('informal') ? 'ты' : 'вы', jokes: !line('no_jokes') && (own || line('jokes')),
        // swearing comes with the tone alone, which only he can choose; a line can take it away and never bring it
        swear: s.tone === 'mate' && !line('no_swearing'), short: line('short')
    };
}
const told = (s) => (s.adapt ? s.lines.map((x, i) => ({ no: i + 1, id: x.id, text: textOf(x) })) : []);
const currency = (s) => { const x = s.adapt ? s.lines.find((y) => y.kind === 'currency') : null; return x ? x.currency : null; };

/** The words for him: [на «вы», на «ты»]. */
const WORDS = {
    added: ['Запомнил', 'Запомнил'], known: ['Уже помню', 'Уже помню'], dropped: ['Забыл', 'Забыл'], nothing: ['Такого я и не помню', 'Такого я и не помню'],
    off: ['Сейчас ничего не запоминаю: это выключено в «Ещё › Что я о вас помню»', 'Сейчас ничего не запоминаю: это выключено в «Ещё › Что я о вас помню»'],
    full: ['Список того, что я помню, полон. Удалите лишнее в «Ещё › Что я о вас помню»', 'Список того, что я помню, полон. Удали лишнее в «Ещё › Что я о вас помню»'],
    today: ['Сегодня я уже запомнил одно. Скажите об этом завтра', 'Сегодня я уже запомнил одно. Скажи об этом завтра'],
    apart: ['Обычную цену или валюту запомню, если сказать об этом отдельно', 'Обычную цену или валюту запомню, если сказать об этом отдельно'],
    refused: ['Такое не запоминаю: только о машине и о том, как с вами говорить', 'Такое не запоминаю: только о машине и о том, как с тобой говорить']
};

/**
 * heard: { style: 'plain' | 'casual' | 'rough' | null, asked: he said «запомни» or «забудь» himself, add: a line | null (entry()), no: a line may not be
 * kept, drop: the ids of lines | null, apart: he asked for a usual price or currency in one breath with a record: only by itself }. day: his own day, YYYY-MM-DD. The list grows by one line a day at most; a newer line in the place
 * of an older one of the same slot is no growth.
 */
function learn(s, heard, o) {
    if (o.id && s.ids.indexOf(o.id) >= 0) return { state: s, did: null, text: null };
    const h = isObj(heard) ? heard : {}, asked = h.asked === true, s1 = Object.assign({}, s, o.id ? { ids: s.ids.concat(o.id).slice(-MAX.ids) } : {});
    const words = (did, e) => (asked ? WORDS[did][voice(s1).you === 'ты' ? 1 : 0] + (e ? ': ' + textOf(e) : '') : null), end = (did, e) => ({ state: s1, did, text: words(did, e) });
    if (s.tone === 'calm' && s.adapt && s.asked === null && (h.style === 'casual' || h.style === 'rough')) {
        s1.loose = Math.min(9, s.loose + 1);
        if (h.style === 'rough' || s1.loose >= 2) s1.asked = 'due';
    }
    if (Array.isArray(h.drop)) {
        const gone = asked ? s.lines.filter((x) => h.drop.indexOf(x.id) >= 0) : [];
        s1.lines = s.lines.filter((x) => gone.indexOf(x) < 0);
        s1.seen = denied(s, gone, o.now);
        return gone.length ? end('dropped', gone.length === 1 ? gone[0] : null) : asked ? end('nothing') : { state: s1, did: null, text: null };
    }
    if (h.apart === true && asked && s.adapt) return end('apart');
    const e = h.add ? entry(h.add) : null;
    if (!e) return asked ? end(s.adapt ? 'refused' : 'off') : { state: s1, did: null, text: null };
    if (!s.adapt) return end('off');
    const same = s.lines.find((x) => slotOf(x) === slotOf(e)), mark = hash(s, e), was = s.seen.find((x) => x.h === mark);
    if (same && textOf(same) === textOf(e)) return end('known', e);
    if (!asked && !(was && was.n === 1)) {
        // said once is not enough; what he deleted is not even counted
        if (!was) s1.seen = s.seen.concat({ h: mark, n: 1, at: o.now }).slice(-MAX.seen);
        return { state: s1, did: was ? null : 'noted', text: null };
    }
    if (!same && s.grown === o.day) return end('today');
    if (!same && s.lines.length >= MAX.lines) return end('full');
    // (by the thing said: the bridge that answers him and the receiver that keeps the line make the same one)
    let id = o.id ? crypto.createHash('sha256').update(s.salt + '\nline\n' + o.id).digest('hex').slice(0, 12) : null;
    while (id === null || s.lines.some((x) => x.id === id)) id = crypto.randomBytes(6).toString('hex');
    s1.lines = s.lines.filter((x) => x !== same).concat(Object.assign({ id, at: o.now }, e));
    s1.seen = s.seen.filter((x) => x.h !== mark);
    if (!same) s1.grown = o.day;
    return end('added', e);
}

module.exports = { clean, shape, change, sayOf, learn, voice, told, currency, entry, textOf, refused, person, fold, tokens, zone, TONES, KINDS, SUBJECT, MANNER, MAX };
