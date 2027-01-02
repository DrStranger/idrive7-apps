// The JSON of server/lib/ui_web.js (and the reports module's data, lib/report_pages.js).

export type AppInfo = {
  version: string | null;
  tz: string;
  built: boolean;
  modules: { cams: boolean; reports: boolean; racebox: boolean; dash?: boolean };
  pending: number;
  pairOpen: boolean;
  tiles: boolean;
  /** the session's CSRF token: every POST of the page sends it as x-csrf-token (lib/api.ts) */
  csrf: string | null;
  /** the owner's login name */
  user: string | null;
};

/** boost: kPa; bar() of format.ts writes it in bar */
export type Max = { speed: number | null; rpm: number | null; boost: number | null; oil: number | null; coolant: number | null; gearbox: number | null };

export type TripRow = {
  car: string;
  trip: string;
  start: number | null;
  duration_ms: number;
  moving_ms: number;
  km: number | null;
  max: Max;
  segs: number;
  missing: [number, number][];
  final: boolean;
  bytes: number;
  /** the trip counted instead: another app of the car recorded the same drive longer */
  copy?: string;
};

export type Trips = {
  /** over: the cars that are refused for having used up their part of the space */
  disk: { used: number; max: number; free: number | null; pct: number | null; over?: string[] };
  pending: number;
  total: number;
  month: { trips: number; km: number | null; moving_ms: number };
  days: { day: string; km: number | null; n: number }[];
  page: number;
  pages: number;
  manyCars: boolean;
  trips: TripRow[];
};

export type Series = { key: string; label: string; color: string; dash: boolean };
export type Chart = { title: string; unit: string; h: number | null; series: Series[] };
export type Column = { v?: (number | null)[]; lo?: (number | null)[]; hi?: (number | null)[]; brk: number[] };

export type Run = {
  kind: string;
  label: string;
  t_s: number | null;
  at: number | null;
  trip: string | null;
  tripThere: boolean;
  gear: [number | null, number | null];
  ambient_c: number | null;
  oil_c: number | null;
  mode: string | null;
  max_g?: number | null;
  car: boolean;
  inexact: boolean;
  record: boolean;
};

export type Wheels = { fl: number | null; fr: number | null; rl: number | null; rr: number | null };

export type Report =
  | { state: 'wait' | 'computing'; waitH: number; counting?: number }
  | {
      state: 'ok';
      /** how many trips of the car the server still counts */
      counting?: number;
      stale: 'segs' | 'rules' | null;
      partial: boolean;
      warnings: string[];
      /** the drive modes' shares of the trip (receiver 0.34.0); null for an older report or none recorded */
      modes?: { text: string; list: { code: string; label: string; ms: number; pct: number }[] } | null;
      /** the refuels before and in this trip, in words (receiver 0.36.0); tank: the one that ended there */
      refuels?: {
        text: string;
        litres: number;
        more: boolean;
        tank: { km: number | null; litres: number | null; l100: number | null; from: number | null; first: boolean; gap: boolean; more: boolean } | null;
      }[];
      runs: Run[];
      runsMore: number;
      notes: { inexact: boolean; car: boolean };
      tyres: { start: Wheels | null; med: Wheels | null; end: Wheels | null; delta: Wheels | null } | null;
      tg: string;
    };

export type TripView = {
  start: number | null;
  end: number | null;
  timeKnown: boolean;
  clock: 'ok' | 'partial' | 'unset';
  duration_ms: number;
  moving_ms: number;
  km: number | null;
  dist_src: 'speed' | 'gps' | null;
  avg: number | null;
  max: Max & { boost_fes: number | null; boost_dme: number | null; intake: number | null };
  ambient: [number | null, number | null];
  g: { long: [number | null, number | null]; lat: [number | null, number | null] };
  segs: number;
  missing: [number, number][];
  final: boolean;
  variants: number;
  rows: number;
  bytes: number;
  app: string | null;
  /** the app that recorded it: Cat Clusters, Cat Link */
  by: string;
  lost: number;
  warn: number;
};

export type Track = {
  src: 'pos' | 'gnss';
  w: number;
  h: number;
  pts: [number, number, number | null, number][];
  ll: [number, number][];
  bands?: [number | null, string][];
  osm: string;
};

export type Trip = {
  car: string;
  trip: string;
  view: TripView;
  t0: number;
  t1: number;
  off: number | null;
  cols: number;
  charts: Chart[];
  others: { title: string; unit: string; n: number }[];
  data: Record<string, Column>;
  gg: { n: number; range: number; cells: Record<string, number> } | null;
  track: Track | null;
  report: Report | null;
  /** the trip counted instead of this one, or null */
  copy: string | null;
  /** the same drive by the other app, not counted because this one is */
  copies: string[];
  racebox: RbHit[];
  files: { csv: string; excel: string; gpx: string | null };
};

export type TripMore = { t0: number; t1: number; cols: number; others: Chart[]; data: Record<string, Column> };

export type Cars = {
  message: string | null;
  /** ... which says that something went wrong */
  warn: boolean;
  pair: 'on' | 'off';
  left: number;
  pending: { id: string; code: string; car: string; app: string | null; name: string; ip: string | null; at: number }[];
  cars: {
    car: string;
    keys: { fp: string; static: boolean; added: number | null; used: number | null; app: string | null; name: string; cc: string | null }[];
    /** «моя машина»: the cameras of the bought bases go to it */
    mine: boolean;
    logs: { name: string; bytes: number; href: string }[];
    logsMore: number;
  }[];
  /** cars without a key and a trip, of which something else lies here */
  rest: string[];
};

/** The phone app's phones and the code that waits for one (server/lib/app_web.js); left: ms. */
export type Phones = {
  message: string | null;
  unread: boolean;
  left: number;
  code: string | null;
  link: string | null;
  phones: { id: string; name: string; app: string | null; added: number; used: number | null }[];
};

/** Who is logged in on the site (server/lib/logins.js); me: this browser. */
export type Logins = { message: string | null; logins: { ua: string; created: number; seen: number; me: boolean }[] };

export type Mark = { v: number | null; trip: string | null; tripThere: boolean; at: number | null } | null;

export type Records = {
  counting?: number;
  cars: {
    car: string;
    top: { '0-100': Run[]; '80-120': Run[] };
    last: Run[];
    other: { max_kmh: Mark; g_lat: Mark; g_brake: Mark; longest: Mark };
    tyres: { trip: string; tripThere: boolean; at: number | null; med: Wheels | null; delta: Wheels | null }[];
  }[];
  empty: string;
  carNote: string;
};

export type Wheel = 'fl' | 'fr' | 'rl' | 'rr';

/** One wheel against its own habit: bar at 20 °C (server/lib/car_health.js, «The API»). */
export type WheelHealth = {
  /** the median of its last trips */
  now: number | null;
  /** its habit: the median of the first trips since it was last pumped; null while there are too few */
  base: number | null;
  /** base - now */
  loss: number | null;
  /** 0 holds; 1 lost 0.15 bar, one more per 0.10; never back down until it is pumped */
  level: number;
  /** ms: the first trip since it was last pumped or the wheels were changed */
  since: number | null;
  /** trips still needed before it is judged */
  need: number;
  /** the car's own last reading, not brought to 20 °C */
  raw: number | null;
};

export type Tank = {
  from: number | null;
  to: number | null;
  km: number | null;
  litres: number | null;
  l100: number | null;
  /** since the first record, not since a refuel */
  first: boolean;
  /** a refuel in it went by unrecorded: the litres are of no use */
  gap: boolean;
  /** the last kilometres before the pump unrecorded: more litres than these */
  more: boolean;
  /** its litres at the price of the refuel that ended it (receiver 0.37.0), in words too; km: a kilometre's */
  cost?: { sum: number; km: number | null; cur: string; text: string } | null;
};

export type CarHealth = {
  /** after a button (?m=), in words */
  message: string | null;
  cars: string[];
  car: string | null;
  /** older trips the server still counts after an update; above 0 the rest is of a part of the history only */
  counting: number;
  /** what of the lists here lies in the files of their years */
  older?: string[];
  tyres: {
    wheels: Record<Wheel, WheelHealth>;
    /** the trips with enough minutes at speed, oldest first; tripThere: false when the trip was deleted from the server */
    series: ({ t: number; trip: string; tripThere: boolean } & Wheels)[];
    verdict: string | null;
    /** at least one wheel is judged; else need: the trips still to go */
    enough: boolean;
    need: number;
    /** false: 3 trips or more on these wheels and never a pressure with its temperature */
    seen: boolean;
    /** ms: the changes of the wheels within the series and the last one, oldest first; a trip with t >= it is after it */
    changed: number[];
    /** the change marked last: at, its place; set, when it was marked (undo takes it by that); undo: it can still be taken back */
    swap: { at: number; set: number; undo: boolean } | null;
    /** the last trips, newest first: what the change can be put before */
    before: { trip: string; t: number }[];
  };
  fuel: {
    level_l: number | null;
    range_km: number | null;
    at: number | null;
    /** false: there are trips, and never a level in them */
    seen: boolean;
    /** since the last refuel; null: no level ever; gap: a refuel went by unrecorded, so no number for this tank */
    current: { km: number | null; litres: number | null; l100: number | null; since: number | null; gap: boolean } | null;
    /** the last price of a litre the owner told; at: that refuel */
    price?: { perL: number; cur: string; at: number | null } | null;
    /** the closed ones, newest first */
    tanks: Tank[];
  };
  /** what the owner's papers say was done (receiver 0.38.0); null: no such paper */
  service?: CarService | null;
  /** what the car read out of its own fault memory, where `bmw` has no list to hold it (receiver 0.46.0) */
  faults?: Faults | null;
  /** what BMW says of the car between the trips (receiver 0.41.0); null: the page is of another car than the one that drove last */
  bmw?: Bmw | null;
};

/**
 * The last oil change and the last of each other work, by the papers; the texts are ready, ago: «12 400 км и 7 мес. назад». dateText null: the
 * paper has no date that could be read. next, left, leftDays: when the paper says when the next one is due; left «−150 км», leftDays below 0:
 * overdue; leftDays 0: today.
 */
export type CarService = {
  /** est: the mileage is by the trips, not from the paper */
  oil: { dateText: string | null; odo: string | null; ago: string; next: string | null; left: string | null; leftDays: number | null; est: boolean } | null;
  last: { label: string; dateText: string | null; odo: string | null; ago: string; next: string | null; left: string | null; leftDays: number | null }[];
};

/**
 * «Техсостояние» (receiver 0.43.0; server/HEALTH.md, the answer of the app's GET /api/app/v1/health): what was done to the car and when the next time
 * is. The texts are ready. state: due «пора», soon «скоро», ok, none: nothing is known, age: done once and no term is known (no word, no colour). by usual: our
 * default, never BMW's word and never a warning.
 */
export type CarRow = {
  id: string;
  group: string;
  name: string;
  state: 'due' | 'soon' | 'ok' | 'none' | 'age';
  stateText: string | null;
  last: { text: string; agoText: string | null } | null;
  next: { by: 'owner' | 'paper' | 'bmw' | 'car' | 'usual'; byText: string; text: string; aboutText: string | null } | null;
  also: string | null;
  notes: string[];
  facts: { label: string; text: string }[];
  interval: CarInterval | null;
  /** nothing is known of the last time: counted from the car's first day (0.45.0) */
  fromNew?: boolean;
  mute: boolean;
  history: { kind: string; kindText: string; dateText: string; kmText: string | null; part: string | null; sumText: string | null; seller: string | null; set: string | null; src: 'owner' | 'paper'; papers: string[] }[];
};
/**
 * How often. by: owner his own, car counted for this very car, usual what is usual for any (null: no number); usual: what stands when his own is put
 * away. can: false for what ends on a day. parts: the reasons one by one. A receiver before 0.45.0 has neither `car` nor parts.
 */
export type CarInterval = {
  km: number | null;
  months: number | null;
  by: 'owner' | 'car' | 'usual' | null;
  text: string | null;
  why: string | null;
  parts?: string[];
  can: boolean;
  usual: { km: number | null; months: number | null; by?: 'car' | 'usual' } | null;
};
/** What car it is, each value or null (receiver 0.45.0). */
export type CardValues = {
  make: string | null;
  model: string | null;
  series: string | null;
  engine: string | null;
  year: number | null;
  power: 'petrol' | 'diesel' | 'hybrid' | 'electric' | null;
  turbo: boolean | null;
  gear: 'auto' | 'dct' | 'cvt' | 'manual' | 'none' | null;
  awd: boolean | null;
  kw: number | null;
};
/**
 * values: what counts; own: only what the owner said; from: whose each value is (owner with no own: it follows from his words). ask: the one value
 * that would change the intervals most, as a question; askOptions: its answers, set to be sent as it is.
 */
export type CarCard = {
  title: string | null;
  facts: string[];
  by: 'owner' | 'bmw' | 'papers' | null;
  byText: string | null;
  values: CardValues;
  own: CardValues;
  from: Record<keyof CardValues, 'owner' | 'bmw' | 'papers' | null>;
  ask: string | null;
  askField: keyof CardValues | null;
  askOptions: { label: string; set: Partial<CardValues> }[];
  rev: number;
};
export type CarTable = {
  counting?: number;
  cars: string[];
  car: string | null;
  rev: number;
  /** the server's day, YYYY-MM-DD */
  today: string;
  /** a receiver before 0.45.0 has no such member; null: a table of the papers alone */
  card?: CarCard | null;
  head: string;
  counts: { due: number; soon: number };
  bmw: { text: string } | null;
  visit: { text: string } | null;
  groups: { id: string; name: string }[];
  /** due first, then soon, then the rest by group */
  rows: CarRow[];
  /** mark: what a tap sends, with an id and the rev; open done: «сделано» of that row is to be filled in, its date first */
  asks: { id: string; text: string; options: { label: string; mark: Record<string, unknown>; open?: 'done'; row?: string }[] }[];
};

/** A note of the BMW block, its words made by the server (server/lib/report_bmw.js): of the connection, or of how old BMW's word is. */
export type BmwNote = { tone: 'info' | 'warn' | 'ok'; title: string | null; text: string };

/**
 * The car as BMW last heard of it. at: BMW's own time of the lock, the doors, the windows and the lids (ms); head and sub: that in words;
 * tone dim: nothing to rely on now (the lock is not known, the server lost touch with BMW, or a trip ended after BMW's word); old: that
 * said in words, or that the car has been silent for days. nums_at: BMW's time of the figures. The pressures are the car's own readings,
 * target: the pressure the car itself wants for that wheel. faults: codes kept in the car's memory; faults_more: Bmw.faults has their list;
 * faults_care: the most that one of them asks for; faults_part: some control units did not answer when the car read its memory, so that is not all.
 * lock, open (the parts in words) and times (BMW's time of each figure) are for the phone app.
 */
export type BmwCar = {
  at: number | null;
  head: string;
  tone: 'ok' | 'warn' | 'dim';
  sub: string | null;
  old: BmwNote | null;
  nums_at: number | null;
  fuel_l: number | null;
  fuel_pct: number | null;
  range_km: number | null;
  odo_km: number | null;
  tyres: Record<Wheel, { bar: number | null; target: number | null }>;
  volt: number | null;
  service: { text: string; late: boolean } | null;
  faults: number | null;
  faults_more: boolean;
  faults_care: 'soon' | 'show' | null;
  faults_part?: boolean;
  lock: 'locked' | 'partly' | 'unlocked' | null;
  open: string[];
  times: { fuel_l: number | null; range_km: number | null; odo_km: number | null; tyres: number | null; volt: number | null };
};

/**
 * An entry of the car's fault memory. unit: the control unit's address. title: what it means, or null; then text may say what kind of
 * entry it is. sure: how far the title can be trusted; by: whose it is, our table's, BMW's own words (the owner's files) or Claude's; last: only of
 * one that is gone. exact: only of BMW's words, whether they are of this very unit. back: when it came back after it was gone (backs: how often), first stays. wait: nobody has looked for its meaning yet.
 * now: whether it is there now, by the car's own last reading (receiver 0.46.0); null: only BMW has it (from), or its unit has not answered since, or that was over a week ago. seen_car: when the
 * car saw it last.
 */
export type Fault = {
  id: string;
  unit: number;
  unit_name: string;
  unit_short: string | null;
  code: string;
  title: string | null;
  text: string | null;
  care: 'show' | 'soon' | null;
  sure: 'known' | 'likely' | null;
  exact?: boolean;
  by: 'table' | 'bmw' | 'claude' | null;
  src: string[];
  first: number;
  back: number | null;
  backs: number;
  fresh: boolean;
  wait: boolean;
  now?: boolean | null;
  from?: 'car' | 'bmw' | 'both';
  seen_car?: number | null;
  last?: number;
};

/**
 * The entries as the phone app gets them too (server/APP.md). busy: codes without a meaning are being looked up; why: why they are not. whole: false when BMW cut the list off.
 * at: BMW's list; car_at: the car's own reading; cleared: the last clear in the car: units, how many entries were there (n, null: unknown) and how many of them are back (null with it).
 */
export type Faults = {
  v: 1;
  at: number | null;
  n: number | null;
  whole: boolean;
  busy: boolean;
  why: string | null;
  items: Fault[];
  gone: Fault[];
  car_at?: number | null;
  cleared?: { at: number; units: number; back: number | null; n: number | null } | null;
  /**
   * how many control units answered that reading, and the names of those that did not: 8 at most, what matters most first; grave: the addresses of the airbags, the brakes and the
   * steering among them (so the first of the names are theirs)
   */
  car_units?: { ok: number; refused: number; silent: number; grave?: number[]; names?: string[] } | null;
};

/**
 * «По данным BMW» of /ui/api/car. state none: the BMW container has not answered yet. first: the block stands above the tyres, else it
 * is one quiet line at the bottom. busy: something is on its way, the page reads itself again in 2 s. code: what the owner confirms at
 * BMW's site, left_min: for how long. can: the buttons that would work now. foot: the lines under the block, ready.
 */
export type Bmw = {
  state: 'none' | 'off' | 'ready' | 'wait' | 'on' | 'lost';
  first: boolean;
  busy: boolean;
  note: BmwNote | null;
  code: { code: string; link: string | null; left_min: number } | null;
  can: { connect: boolean; disconnect: boolean; refresh: boolean };
  car: BmwCar | null;
  /** null: BMW is not in use, or its files cannot be read */
  faults: Faults | null;
  foot: string[];
};

/** Reading the papers: why, in words, when it is off (on: false) or waits (on: true); month: «1,24 $ из 10 $»; seen: the bridge has told its state. */
export type PapersState = { on: boolean; why: string | null; month: string | null; seen: boolean; /** a group is bound: photos are taken from the app only */ group?: boolean };

/** A receipt, a work order or another paper as Claude read it from a photo (server/PAPERS.md); the sums are ready texts. */
export type Paper = {
  id: string;
  car: string | null;
  kind: string;
  label: string;
  title: string | null;
  /** 23.12.2026; null: the paper has none that could be read */
  dateText: string | null;
  time: string | null;
  /** when he sent it, with the full date: the month of a paper without its own */
  sentText: string;
  seller: string | null;
  total: string | null;
  odo: string | null;
  /** odo is by the trips, not from the paper */
  odoEst: boolean;
  /** refuel: the refuel it belongs to; waiting: that one has not come from the car yet */
  fuel: { text: string; refuel: string | null; waiting: boolean } | null;
  items: { name: string; orig: string | null; type: string; qty: string | null; sum: string | null }[];
  services: string[];
  next: string | null;
  /** the last day of an insurance, a vignette, an inspection: 14.01.2027 (receiver 0.43.0) */
  until?: string | null;
  /** what he wrote under the photo; of a record that was said, what was said of the car itself */
  note: string | null;
  warn: string[];
  /** he said it in the phone app: there is no paper behind it */
  src?: 'say';
  pages: { href: string; pdf: boolean }[];
};

export type Papers = {
  message: string | null;
  state: PapersState;
  /** newest year first; a sum per currency */
  totals: { year: number; rows: { kind: string; label: string; sums: string[]; n: number }[] }[];
  /** newest first */
  papers: Paper[];
  /** photos and words that came to nothing; absent: none */
  unread?: { id: string; sentText: string; why: string; note: string | null; pages: { href: string; pdf: boolean }[]; /** words, no photo */ said?: boolean }[];
};

export type Tg = {
  message: string | null;
  dirOk: boolean;
  nodir: string;
  on: boolean;
  why?: 'bad_token' | 'off';
  stale?: { since: number | null } | null;
  connecting?: boolean;
  bot?: string | null;
  bound?: { tail: string; since: number | null } | null;
  code?: { code: string; left_min: number; link: string | null } | null;
  burned?: boolean;
  blocked?: boolean;
  /** what to say when another program reads the bot's messages, and when a group is bound (receiver 0.50.0); absent: neither */
  conflict?: string;
  group?: string;
  sent?: { at: number | null; kind: 'test' | 'trip' | 'fuel' | 'price' | 'sum' | 'health' | 'paper' | 'login' | 'storm' | 'lock' | 'open' | 'bmw'; ok: boolean; why: string | null }[];
  /** the state of /ui/api/papers (receiver 0.38.0) */
  papers?: PapersState | null;
};

export type Msg = { code: string; tone: string; text: string } | null;
export type Line = { tone: string; text: string };

export type Cams = {
  message: Msg;
  lines: Line[];
  attention: { text: string; held?: { source: string; cc: string; held: string } }[];
  files: string[];
  dups: Line | null;
  footer: string[];
  countries: {
    cc: string;
    ru: string;
    mode: string;
    mobile: boolean;
    fetch: boolean;
    total: number;
    hidden: number;
    types: { fixed: number; red_light: number; average_section: number; mobile_zone: number; zone: number };
    sources: string;
    fresh: string;
    legal: string;
    legalRu: string;
    note: string;
  }[];
  sources: { id: string; ru: string; lic: string; link: string; file: boolean; last: string; count: number; merged: number; added: number; on: boolean }[];
  marks: {
    id: string;
    car: string;
    when: string;
    kind: string;
    kindRu: string;
    kmh: number | null;
    lat: number;
    lon: number;
    near: string;
    accept: null | { hide: true } | { kinds: { k: string; ru: string }[]; t: string; p: string; v: string; d: string; c: string };
  }[];
  /** null: they cannot be read now, which is not the same as none */
  marksTotal: number | null;
  marksCars: { car: string; n: number }[];
  accepted: { id: string; car: string; typeRu: string; maxspeed: number; dir: string; ccRu: string; lat: number; lon: number }[];
  acceptedTotal: number;
  manual: { id: string; type: string; typeRu: string; unofficial: boolean; maxspeed: number; dir: string; cc: string; ccRu: string; note: string; lat: number; lon: number }[];
  manualTotal: number | null;
  hidden: { mark: string; car: string; typeRu: string; maxspeed: number; ccRu: string; lat: number; lon: number }[];
  packs: { set: string; serial: number | null; count: number | null; size: string; built: string }[];
  choices: { types: { k: string; ru: string }[]; modes: { mo: string; ru: string }[]; countries: { cc: string; ru: string }[] };
};

export type RbLinks = { to: string; openlap: string; vbo: string; src?: string };
export type RbHit = { car: string; id: string; span: string; hz: number | null; q: string; qRu: string; links: RbLinks };

export type RbList = {
  message: Msg;
  cars: string[];
  uploadMb: number;
  ready: boolean;
  nodir: boolean;
  files: { car: string; id: string; span: string; t0: number; dur: string; hz: number | null; name: string; matching: boolean; trips: { q: string; qRu: string }[]; links: RbLinks }[];
};

export type RbFile = {
  car: string;
  id: string;
  message: Msg;
  span: string;
  name: string;
  kind: string;
  mb: string;
  from: string;
  to: string;
  dur: string;
  n: number;
  hz: string;
  stats: { gaps: number; max_kmh: number | null; km: number | null; g_lat: number | null; g_brake: number | null; g_acc: number | null; sats: number | null };
  warnings: string[];
  match: {
    state: 'none' | 'empty' | 'ok';
    stale: boolean;
    rows: { trip: string; tripThere: boolean; start: string; q: string; qRu: string; why: string | null; lag: string; drift: string; fit: string; speedo: string }[];
  };
  links: RbLinks;
  t0: number;
  t1: number;
  off: number;
  cols: number;
  charts: Chart[];
  data: Record<string, Column>;
  track: Track | null;
};

/** /ui/api/keep: what there is to take along, bring in or delete (server/lib/keep_web.js). */
export type Unread = { n: number; list: { path: string; name: string; text: string }[]; cut: { n: number; names: string[] } };
export type Keep = {
  n: { trips: number; segs: number; logs: number; papers: number; pages: number; faults: number; racebox: number; dash: number; files: number; bytes: number };
  bytes: number;
  cars: { car: string; trips: number; keys: number }[];
  phones: number;
  empty: boolean;
  why: string[];
  unknown: string[];
  aside: string[];
  /** what the server put aside of a broken file, each since when; out: it is in no archive */
  copies: { path: string; name: string; day: string; out: boolean }[];
  /** the years of his lists that no page counts with any more */
  older: string[];
  /** the room for a car's logs */
  logs: { mb: number; n: number };
  /** files that would go into the archive's folder unread/; checking: not all is looked at yet; text: why there would be no archive at all */
  unread: Unread & { checking: boolean; text: string | null };
  /** what lies in unread/ here: came with an archive */
  kept: string[];
  /** the lists as he reads them */
  names: { unknown: string[]; aside: string[]; kept: string[]; left: string[] };
  counting: number;
  waiting: number;
  last: { at: number; kind: 'wipe' | 'import'; what: 'all' | 'car' | 'trip' | null; left: string[]; n: number; undone?: boolean } | null;
  connected: { telegram: boolean; bmw: boolean };
  room: number;
  busy: 'out' | 'in' | 'wipe' | null;
  broke: { at: number; text: string } | null;
};
