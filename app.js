// Łowca okazji – panel webowy.
// Czyta i zapisuje te same pliki co bot (produkty.json, stan/stan.json) w repozytorium GitHub,
// więc zmiany z aplikacji i z Discorda są ze sobą zawsze zsynchronizowane.

const API = 'https://api.github.com';
const WORKFLOW = 'lowca.yml';
const KLUCZ_TOKEN = 'lowca.token';
const KLUCZ_REPO = 'lowca.repo';
const DOMYSLNE_REPO = 'wozniczu/lowca-okazji';

const $ = (sel, el = document) => el.querySelector(sel);

// ------------------------------------------------------------ GitHub API

class GitHub {
  constructor(token, repo) { this.token = token; this.repo = repo; }

  async req(method, path, body) {
    const r = await fetch(`${API}/repos/${this.repo}${path}`, {
      method,
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${this.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!r.ok) {
      const err = new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`);
      err.status = r.status;
      throw err;
    }
    return r.status === 204 ? null : r.json();
  }

  async plik(sciezka) {
    const d = await this.req('GET', `/contents/${sciezka}?ref=main`);
    const bajty = Uint8Array.from(atob(d.content.replace(/\n/g, '')), (c) => c.charCodeAt(0));
    return { dane: JSON.parse(new TextDecoder().decode(bajty)), sha: d.sha };
  }

  async zapiszPlik(sciezka, dane, sha, opis) {
    const bajty = new TextEncoder().encode(JSON.stringify(dane, null, 2) + '\n');
    let bin = '';
    for (const b of bajty) bin += String.fromCharCode(b);
    return this.req('PUT', `/contents/${sciezka}`, {
      message: opis, content: btoa(bin), sha, branch: 'main',
    });
  }

  uruchomSzukanie(produkt = '') {
    return this.req('POST', `/actions/workflows/${WORKFLOW}/dispatches`, {
      ref: 'main', inputs: produkt ? { produkt } : { szukaj_teraz: 'true' },
    });
  }

  async ostatnieUruchomienie() {
    const d = await this.req('GET', `/actions/workflows/${WORKFLOW}/runs?per_page=1`);
    return d.workflow_runs[0] ?? null;
  }
}

// Tryb demo (?demo) – lokalne dane, bez sieci. Do podglądu wyglądu.
class GitHubDemo {
  constructor() {
    const teraz = Date.now();
    const przed = (min) => new Date(teraz - min * 60e3).toISOString();
    this.pliki = {
      'produkty.json': {
        ustawienia: { co_ile_godzin: 4, pokazuj_podejrzane: true },
        produkty: [
          { nazwa: 'MAKCU ESP32-S3', max_cena: null, uzywane: false, tylko_polska: false, aktywny: true },
          { nazwa: 'Sony WH-1000XM6', max_cena: 1150, uzywane: true, tylko_polska: true, aktywny: true },
          { nazwa: 'PlayStation 5 Pro', max_cena: 2400, uzywane: false, tylko_polska: false, aktywny: false },
        ],
      },
      'stan/stan.json': {
        wersja_cen: 3,
        ostatnie_szukanie: przed(75),
        darmowe_modele: ['opencode-go/beam-contributor#max', 'opencode-go/iceman-contributor-free'],
        szukania: {
          'MAKCU ESP32-S3': { data: przed(75), ok: true, ofert: 3, blad: null },
          'Sony WH-1000XM6': { data: przed(75), ok: false, ofert: 0, blad: 'przekroczono limit czasu' },
        },
        aktualne: {
          'MAKCU ESP32-S3': [
            { klucz: 'kamami.pl/esp32/1206372-makcu', url: 'https://kamami.pl/esp32/1206372-makcu', sklep: 'Kamami.pl', kraj: 'Polska', stan: 'nowy', dostawa: 'wysyłka 24h', cena: 122.59, cena_produktu: 113.69, wysylka: 8.9, waluta: 'PLN', podejrzana: false, cena_potwierdzona: true, nazwa_na_stronie: 'MAKCU – przełącznik DMA', uwagi: 'Automat GLS 8,90 zł.' },
            { klucz: 'hexdma.com/hardware/makcu', url: 'https://hexdma.com/hardware/makcu/', sklep: 'HexDMA', kraj: 'Chiny', stan: 'nowy', dostawa: 'wysyłka 3–7 dni', cena: 171.06, cena_produktu: 171.06, wysylka: null, waluta: 'PLN', podejrzana: false, cena_potwierdzona: true, nazwa_na_stronie: 'MAKCU – przełącznik DMA', uwagi: '' },
            { klucz: 'esp32s.com/product/makcu', url: 'https://esp32s.com/product/makcu', sklep: 'ESP32s.com', kraj: 'Chiny', stan: 'nowy', dostawa: 'wysyłka 1–2 dni', cena: 49.28, cena_produktu: 49.28, wysylka: null, waluta: 'USD', cena_oryginalna: 13.5, podejrzana: false, cena_potwierdzona: false, powod_niesprawdzenia: 'strona nie podaje ceny w danych', uwagi: 'Możliwe cło i VAT przy imporcie.' },
          ],
        },
      },
    };
  }
  async plik(s) { return { dane: structuredClone(this.pliki[s]), sha: 'demo' }; }
  async zapiszPlik(s, dane) { this.pliki[s] = structuredClone(dane); }
  async uruchomSzukanie() {}
  async ostatnieUruchomienie() {
    return { status: 'completed', conclusion: 'success', created_at: new Date(Date.now() - 20 * 60e3).toISOString(), html_url: '#' };
  }
}

// ------------------------------------------------------------ pomocnicze

const zl = (n) => `${Number(n).toLocaleString('pl-PL', { maximumFractionDigits: n < 100 ? 2 : 0 })} zł`;

function kiedy(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const min = Math.round((Date.now() - d) / 60e3);
  const rel = new Intl.RelativeTimeFormat('pl', { numeric: 'auto' });
  const tekst = Math.abs(min) < 60 ? rel.format(-min, 'minute')
    : Math.abs(min) < 48 * 60 ? rel.format(-Math.round(min / 60), 'hour')
      : rel.format(-Math.round(min / 1440), 'day');
  return `${tekst} (${d.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })})`;
}

const bezpiecznyUrl = (u) => {
  try { const x = new URL(u); return ['http:', 'https:'].includes(x.protocol) ? x.href : null; } catch { return null; }
};

function el(tag, props = {}, ...dzieci) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  e.append(...dzieci.filter((d) => d != null));
  return e;
}

// Komórka tabeli z etykietą; etykieta jest czytana na małym ekranie (układ w bloki).
function komorka(etykieta, props, ...dzieci) {
  const t = el('td', props, ...dzieci);
  if (etykieta) t.dataset.label = etykieta;
  return t;
}

function opisWysylki(o) {
  if (o.wysylka == null) return 'nieznana';
  if (o.wysylka_reczna) return `${zl(o.wysylka)} (Twoja korekta)`;
  if (o.wysylka === 0) return 'darmowa';
  return zl(o.wysylka);
}

// ------------------------------------------------------------ klucze ofert i korekty

const toAliExpress = (host) => /(^|\.)aliexpress\.[a-z.]+$/.test(host);

// Domena sklepu; każda subdomena AliExpress to aliexpress.com (jak w bocie).
const domena = (url) => {
  try {
    const h = new URL(url.includes('://') ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, '');
    return toAliExpress(h) ? 'aliexpress.com' : h;
  } catch { return ''; }
};

// Klucz oferty – ten sam wynik co klucz_oferty w bocie (adresy.py).
const ALI_PRZESUNIECIE = 2251799813685248n;
const SLEDZENIE = /^(utm_|gclid$|fbclid$)/;

function kluczOferty(url) {
  let u;
  try { u = new URL(url.includes('://') ? url : `https://${url}`); } catch { return url; }
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const sciezka = u.pathname;
  let m;
  if (toAliExpress(host) && (m = sciezka.match(/^\/(?:item|i)\/(\d+)\.html/i))) {
    let id = BigInt(m[1]);
    if (m[1].length === 16 && m[1].startsWith('3256')) id -= ALI_PRZESUNIECIE;
    return `aliexpress:${id}`;
  }
  if (/(^|\.)ebay\./.test(host) && (m = sciezka.match(/\/itm\/(?:[^/]+\/)?(\d+)/))) {
    const wariant = u.searchParams.get('var');
    return `ebay:${m[1]}${wariant ? `:${wariant}` : ''}`;
  }
  if (/(^|\.)amazon\./.test(host) && (m = sciezka.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/))) {
    return `amazon:${host}:${m[1]}`;
  }
  if (/(^|\.)alibaba\./.test(host) && (m = sciezka.match(/[_-](\d{8,})\.html/i))) return `alibaba:${m[1]}`;
  const zapytanie = u.search.replace(/^\?/, '').split('&')
    .filter((p) => p && !SLEDZENIE.test(p.split('=')[0])).join('&');
  return `${host}${sciezka.replace(/\/+$/, '')}${zapytanie ? `?${zapytanie}` : ''}`;
}

// Klucz istniejącego wpisu w korektach, który dotyczy tej samej oferty/sklepu.
const kluczWpisu = (slownik, klucz) => Object.keys(slownik).find((x) => kluczOferty(x) === kluczOferty(klucz));

function korekty() {
  konfig.korekty ??= {};
  konfig.korekty.ceny ??= {};
  konfig.korekty.wysylki ??= {};
  konfig.korekty.ukryte ??= [];
  return konfig.korekty;
}

const czyUkryta = (o) => {
  const u = korekty().ukryte;
  const k = kluczOferty(o.url);
  return u.includes(domena(o.url)) || u.some((x) => kluczOferty(x) === k);
};

// Cenę sprawdził kod na stronie sklepu (wersja 3 stanu) albo wpisał właściciel.
const sprawdzona = (o) => o.cena_reczna || (stan.wersja_cen >= 3 && o.cena_potwierdzona === true);

// Przelicza ofertę ze stanu z bieżącymi korektami (bez czekania na kolejne szukanie).
function skoryguj(o) {
  const w = korekty().wysylki[domena(o.url)];
  const reczna = w && w.pln != null;
  const wysylka = reczna ? w.pln : (o.wysylka_agenta !== undefined ? o.wysylka_agenta : o.wysylka);
  const kc = kluczWpisu(korekty().ceny, o.url);
  const c = kc ? korekty().ceny[kc] : null;
  const cenaReczna = c?.pln > 0;
  const produkt = cenaReczna ? c.pln : (o.cena_produktu_agenta ?? o.cena_produktu ?? o.cena);
  return { ...o, wysylka, wysylka_reczna: reczna, cena_reczna: cenaReczna, cena_produktu: produkt,
    cena: Math.round((produkt + (wysylka ?? 0)) * 100) / 100 };
}

// Kurs średni NBP do PLN: tabela A, potem B; tylko kurs z ostatnich 14 dni.
async function kursNbp(waluta) {
  if (waluta === 'PLN') return 1;
  for (const tabela of ['a', 'b']) {
    try {
      const r = await fetch(`https://api.nbp.pl/api/exchangerates/rates/${tabela}/${waluta.toLowerCase()}/?format=json`);
      if (!r.ok) continue;
      const k = (await r.json()).rates[0];
      if (Date.now() - new Date(k.effectiveDate).getTime() <= 14 * 864e5) return k.mid;
    } catch { /* spróbuj następnej tabeli */ }
  }
  throw new Error(`brak aktualnego kursu ${waluta}`);
}

// Kwota korekty; bez kursu bot przelicza ją sam przy następnym uruchomieniu.
const opisKwoty = (w) => {
  const waluta = w.waluta ?? 'PLN';
  if (waluta === 'PLN') return `${w.kwota} PLN`;
  return `${w.kwota} ${waluta}${w.pln != null ? ` ≈ ${zl(w.pln)}` : ' (przeliczę przy następnym uruchomieniu bota)'}`;
};

// Fallback light-dismiss dla przeglądarek bez <dialog closedby> (Safari).
function lightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const poza = (e, d) => {
    const r = d.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const d of document.querySelectorAll('dialog[closedby="any"]')) {
    let wcisnietoPoza = false;
    d.addEventListener('pointerdown', (e) => { wcisnietoPoza = poza(e, d); });
    d.addEventListener('pointerup', (e) => { if (wcisnietoPoza && poza(e, d)) d.close(); });
  }
}

// Otwiera dialog i czeka na przycisk zamykający (returnValue; '' = zamknięty bez wyboru).
function zapytaj(dialog) {
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((ok) => dialog.addEventListener('close', () => {
    const v = dialog.returnValue;
    dialog.returnValue = '';
    ok(v);
  }, { once: true }));
}

// ------------------------------------------------------------ aplikacja

let gh = null;
let konfig = null;
let stan = null;

function komunikat(tekst, rodzaj = '') {
  const k = $('#komunikat');
  k.textContent = tekst;
  k.className = `komunikat ${rodzaj}`;
}

async function wczytaj() {
  komunikat('Wczytuję…');
  try {
    const [k, s, run] = await Promise.all([
      gh.plik('produkty.json'),
      // Pusty stan tylko gdy plik jeszcze nie istnieje; inne błędy idą do użytkownika.
      gh.plik('stan/stan.json').catch((e) => { if (e.status === 404) return { dane: {} }; throw e; }),
      gh.ostatnieUruchomienie().catch(() => null),
    ]);
    konfig = k.dane;
    stan = s.dane;
    renderuj(run);
    komunikat('');
  } catch (e) {
    if (e.status === 401 || e.status === 403 || e.status === 404) {
      komunikat('Brak dostępu do repozytorium – sprawdź token w Ustawieniach.', 'err');
    } else {
      komunikat(`Nie udało się wczytać danych: ${e.message}`, 'err');
    }
  }
}

// Zmienia produkty.json: pobiera świeżą wersję, nakłada zmianę, zapisuje (ponawia przy konflikcie z botem).
// Gdy zmiana nic nie zmienia (zwraca false), rzuca błąd zamiast udawać sukces.
async function zmienKonfig(opis, zmiana) {
  for (let proba = 0; proba < 3; proba++) {
    const { dane, sha } = await gh.plik('produkty.json');
    if (zmiana(dane) === false) throw new Error('Nic nie zmieniono – odśwież dane');
    try {
      await gh.zapiszPlik('produkty.json', dane, sha, `aplikacja: ${opis}`);
      konfig = dane;
      return;
    } catch (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
    }
  }
  throw new Error('Plik był w tym czasie zmieniany przez bota – spróbuj ponownie.');
}

async function akcja(przycisk, opis, fn) {
  if (przycisk) przycisk.disabled = true;
  komunikat(`${opis}…`);
  try {
    const tekst = await fn();
    komunikat(tekst ?? 'Zapisano.', 'ok');
    renderuj();
  } catch (e) {
    komunikat(`Błąd: ${e.message}`, 'err');
  } finally {
    if (przycisk) przycisk.disabled = false;
  }
}

let ostatniRun = null;

function renderuj(run) {
  if (run !== undefined) ostatniRun = run;
  const ust = konfig.ustawienia ?? {};
  const co = ust.co_ile_godzin ?? 4;

  $('#ostatnie-szukanie').textContent = kiedy(stan.ostatnie_szukanie);
  const nastepne = ust.wymus_szukanie || stan.wymus_szukanie
    ? 'zwykle w ciągu 4–8 godzin'
    : stan.ostatnie_szukanie
      ? new Date(new Date(stan.ostatnie_szukanie).getTime() + co * 3600e3)
        .toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })
      : 'zwykle w ciągu 4–8 godzin';
  $('#nastepne-szukanie').textContent = nastepne;

  const sel = $('#co-ile');
  if (!sel.options.length) {
    for (const h of [1, 2, 3, 4, 6, 8, 12, 24]) sel.append(new Option(`${h} h`, h));
  }
  if (![...sel.options].some((o) => +o.value === co)) sel.append(new Option(`${co} h`, co));
  sel.value = co;

  const st = $('#status-uruchomienia');
  st.replaceChildren();
  if (ostatniRun) {
    const ikona = ostatniRun.status !== 'completed' ? '⏳ trwa'
      : ostatniRun.conclusion === 'success' ? '✅ ok' : `❌ ${ostatniRun.conclusion}`;
    const a = el('a', { textContent: `${ikona} · ${kiedy(ostatniRun.created_at).split(' (')[0]}`, target: '_blank', rel: 'noopener noreferrer' });
    const url = bezpiecznyUrl(ostatniRun.html_url);
    if (url) a.href = url;
    st.append(a);
  } else {
    st.textContent = '—';
  }

  const lista = $('#lista-produktow');
  lista.replaceChildren();
  const produkty = konfig.produkty ?? [];
  $('#pusto').hidden = produkty.length > 0;
  for (const p of produkty) lista.append(kartaProduktu(p));
  renderujKorekty();
}

function renderujKorekty() {
  const k = korekty();
  const ul = $('#lista-korekt');
  ul.replaceChildren();
  for (const [d, w] of Object.entries(k.wysylki)) {
    ul.append(el('li', {}, el('span', { textContent: `🚚 ${d}: wysyłka ${opisKwoty(w)}` }),
      el('button', { type: 'button', className: 'ghost', textContent: 'Edytuj', onclick: () => ustawWysylke(d) })));
  }
  for (const [u, c] of Object.entries(k.ceny)) {
    ul.append(el('li', {}, el('span', { textContent: `✏️ cena ${opisKwoty(c)}: ${u}` }),
      el('button', { type: 'button', className: 'ghost', textContent: 'Edytuj', onclick: () => ustawKwote('cena', u) })));
  }
  for (const u of k.ukryte) {
    ul.append(el('li', {}, el('span', { textContent: `🙈 ukryte: ${u}` }),
      el('button', { type: 'button', className: 'ghost', textContent: 'Przywróć', onclick: (e) => akcja(e.currentTarget, 'Przywracam', async () => {
        await zmienKonfig(`pokaż ${u}`, (kk) => {
          const lista = kk.korekty?.ukryte ?? [];
          const i = lista.findIndex((x) => x === u || kluczOferty(x) === kluczOferty(u));
          if (i < 0) return false;
          lista.splice(i, 1);
        });
        return `Przywrócono: ${u}`;
      }) })));
  }
  $('#panel-korekt').hidden = !ul.children.length;
}

// typ "wysylka": klucz = domena sklepu; typ "cena": klucz = adres oferty
const RODZAJE = {
  wysylka: { pole: 'wysylki', tytul: 'Koszt wysyłki do Polski', etykieta: 'Sklep',
    hint: 'Będzie doliczany do wszystkich ofert tego sklepu, także przy powiadomieniach.' },
  cena: { pole: 'ceny', tytul: 'Prawdziwa cena produktu', etykieta: 'Oferta',
    hint: 'Cena samego produktu (bez wysyłki), którą widzisz na stronie. Zastąpi cenę podaną przez agenta.' },
};

async function ustawKwote(typ, klucz, domyslnaWaluta = 'PLN') {
  const r = RODZAJE[typ];
  const dlg = $('#dlg-wysylka');
  const f = $('form', dlg);
  const slownik = korekty()[r.pole];
  const kl = kluczWpisu(slownik, klucz);
  const obecna = kl ? slownik[kl] : null;
  $('#dlg-wysylka-tytul').textContent = r.tytul;
  $('.dlg-wysylka-etykieta', dlg).textContent = r.etykieta;
  $('.dlg-wysylka-domena', dlg).textContent = klucz;
  $('.hint', dlg).textContent = r.hint;
  f.kwota.min = typ === 'cena' ? '0.01' : '0'; // 0 to darmowa wysyłka, ale nie cena produktu
  f.kwota.value = obecna?.kwota ?? '';
  f.waluta.value = obecna?.waluta ?? domyslnaWaluta;
  $('.dlg-wysylka-usun', dlg).hidden = !obecna;
  const wybor = await zapytaj(dlg);
  if (wybor === 'usun') {
    return akcja(null, 'Usuwam korektę', async () => {
      await zmienKonfig(`usuń korektę ${typ} ${klucz}`, (k) => {
        const s = k.korekty?.[r.pole] ?? {};
        const x = kluczWpisu(s, klucz);
        if (!x) return false;
        delete s[x];
      });
      return `Usunięto korektę dla ${klucz}.`;
    });
  }
  if (wybor !== 'zapisz') return;
  const kwota = Number(f.kwota.value);
  const waluta = f.waluta.value;
  await akcja(null, 'Zapisuję', async () => {
    let pln = null;
    try { pln = Math.round(kwota * await kursNbp(waluta) * 100) / 100; } catch { /* bez kursu bot przeliczy przy następnym uruchomieniu */ }
    await zmienKonfig(`${typ} ${klucz}`, (k) => {
      k.korekty ??= {};
      const s = k.korekty[r.pole] ??= {};
      for (const x of Object.keys(s)) if (kluczOferty(x) === kluczOferty(klucz)) delete s[x];
      s[klucz] = { kwota, waluta, pln, data: new Date().toISOString().slice(0, 10) };
    });
    const ile = opisKwoty({ kwota, waluta, pln });
    return typ === 'wysylka' ? `Wysyłka z ${klucz}: ${ile}. Doliczam ją do cen tego sklepu.` : `Cena oferty ustawiona na ${ile}.`;
  });
}
const ustawWysylke = (d) => ustawKwote('wysylka', d);

async function ukryj(o) {
  const d = domena(o.url);
  const dlg = $('#dlg-ukryj');
  $('.dlg-ukryj-domena', dlg).textContent = d;
  const wybor = await zapytaj(dlg);
  if (wybor !== 'oferta' && wybor !== 'sklep') return;
  const klucz = wybor === 'sklep' ? d : o.url;
  akcja(null, 'Ukrywam', async () => {
    await zmienKonfig(`ukryj ${klucz}`, (k) => {
      k.korekty ??= {}; k.korekty.wysylki ??= {}; k.korekty.ukryte ??= [];
      if (k.korekty.ukryte.some((x) => x === klucz || kluczOferty(x) === kluczOferty(klucz))) return false;
      k.korekty.ukryte.push(klucz);
    });
    return `Ukryto: ${klucz}. Nie będzie w liście ani w powiadomieniach.`;
  });
}

// Sklep, kraj i wysyłka pod ceną w nagłówku karty.
const opisSprzedawcy = (o) => `${o.sklep ?? ''}${o.kraj ? ` · ${o.kraj}` : ''} · ${o.wysylka == null ? 'bez wysyłki' : `wysyłka: ${opisWysylki(o)}`}`;

function wierszOferty(o) {
  const url = bezpiecznyUrl(o.url);
  const sklep = url ? el('a', { href: url, target: '_blank', rel: 'noopener noreferrer', textContent: o.sklep ?? url }) : (o.sklep ?? '');
  const oryg = o.waluta && o.waluta !== 'PLN' && o.cena_oryginalna ? ` (${o.cena_oryginalna} ${o.waluta})` : '';
  const pewna = sprawdzona(o);
  const pewnosc = o.cena_reczna ? el('small', { className: 'reczna', textContent: ' Twoja cena' })
    : !pewna ? el('small', { className: 'niepewna', textContent: o.powod_niesprawdzenia || 'cena nie sprawdzona na stronie' }) : null;
  return el('tr', {},
    komorka('Cena', { className: 'cena-kom' }, (pewna ? '' : '≈ ') + zl(o.cena) + oryg, pewnosc ? el('br') : null, pewnosc),
    komorka('Wysyłka', { textContent: opisWysylki(o) }),
    komorka('Sklep', {}, sklep, o.kraj ? ` · ${o.kraj}` : '',
      o.nazwa_na_stronie ? el('br') : null,
      o.nazwa_na_stronie ? el('small', { className: 'niepewna', textContent: o.nazwa_na_stronie }) : null),
    komorka('Stan / dostawa', { textContent: [o.stan, o.dostawa].filter(Boolean).join(' · ') }),
    komorka('Uwagi', { className: 'uwagi' },
      o.podejrzana ? el('span', { className: 'podejrzana', textContent: `⚠️ ${o.powod_podejrzenia || 'podejrzana oferta'} ` }) : null,
      o.uwagi ?? '',
      o.modele?.length ? el('small', { className: 'niepewna', textContent: ` · 🤖 ${o.modele.join(', ')}`, title: 'Modele, które znalazły tę ofertę' }) : null),
    komorka('', { className: 'akcje-oferty' },
      el('button', { type: 'button', className: 'ghost', textContent: '✏️ Cena', title: 'Wpisz prawdziwą cenę tej oferty', onclick: () => ustawKwote('cena', o.url) }),
      ' ',
      el('button', { type: 'button', className: 'ghost', textContent: '🚚 Wysyłka', title: `Ustaw znany koszt wysyłki z ${domena(o.url)}`, onclick: () => ustawWysylke(domena(o.url)) }),
      ' ',
      el('button', { type: 'button', className: 'ghost', textContent: '🙈 Ukryj', title: 'Ukryj tę ofertę albo cały sklep', onclick: () => ukryj(o) })));
}

function kartaProduktu(p) {
  const karta = $('#tpl-produkt').content.firstElementChild.cloneNode(true);
  const aktywny = p.aktywny !== false;
  karta.classList.toggle('wstrzymany', !aktywny);
  $('.nazwa', karta).textContent = p.nazwa;

  const meta = $('.meta', karta);
  const znacznik = (t, kl = '') => el('span', { className: `znacznik ${kl}`, textContent: t });
  meta.append(znacznik(p.max_cena ? `próg ${zl(p.max_cena)}` : 'bez progu – najniższa cena'));
  meta.append(znacznik(p.tylko_polska ? 'tylko Polska' : 'cały świat → PL'));
  if (p.uzywane) meta.append(znacznik('też używane'));
  if (!aktywny) meta.append(znacznik('⏸ wstrzymany', 'pauza'));

  // Najpierw sprawdzone (najtańsze), potem niesprawdzone; podejrzane za normalnymi.
  const oferty = (stan.aktualne?.[p.nazwa] ?? [])
    .filter((o) => !czyUkryta(o)).map(skoryguj)
    .sort((a, b) => (!sprawdzona(a) - !sprawdzona(b)) || ((a.podejrzana === true) - (b.podejrzana === true)) || a.cena - b.cena);
  const sprawdzone = oferty.filter(sprawdzona);
  const niesprawdzone = oferty.filter((o) => !sprawdzona(o));
  const najlepsza = sprawdzone.find((o) => !o.podejrzana);

  const link = $('.cena-link', karta);
  if (najlepsza) {
    $('.cena', karta).textContent = zl(najlepsza.cena);
    const url = bezpiecznyUrl(najlepsza.url);
    if (url) link.href = url;
    $('.cena-opis', karta).textContent = opisSprzedawcy(najlepsza);
    if (p.max_cena && najlepsza.cena <= p.max_cena) $('.cena', karta).textContent += ' 🔥';
  } else {
    $('.cena', karta).textContent = '—';
    $('.cena-opis', karta).textContent = 'brak sprawdzonych ofert';
  }

  const sz = stan.szukania?.[p.nazwa];
  const status = $('.status-szukania', karta);
  if (sz) {
    status.textContent = sz.ok
      ? `Ostatnie szukanie: ${kiedy(sz.data)} · znaleziono ${sz.ofert} ofert`
      : `⚠️ Ostatnie szukanie nieudane (${kiedy(sz.data)}): ${sz.blad ?? ''}`;
    if (sz.modele) {
      status.textContent += ' · ' + Object.entries(sz.modele)
        .map(([m, r]) => `${r.ok ? '✅' : '❌'} ${m}${r.ok ? ` (${r.ofert})` : ''}`).join(', ');
      status.title = Object.entries(sz.modele).filter(([, r]) => !r.ok).map(([m, r]) => `${m}: ${r.blad}`).join('\n');
    }
    status.classList.toggle('err', !sz.ok);
  } else {
    status.textContent = 'Czeka na pierwsze szukanie.';
  }

  const tbody = $('tbody', karta);
  if (!oferty.length) $('.oferty', karta).hidden = true;
  for (const o of sprawdzone) tbody.append(wierszOferty(o));
  if (niesprawdzone.length) {
    tbody.append(el('tr', { className: 'grupa' },
      el('td', { colSpan: 6, textContent: 'Niesprawdzone – cenę podało AI, sprawdź na stronie' })));
    for (const o of niesprawdzone) tbody.append(wierszOferty(o));
  }

  const btnSzukaj = $('.akcja-szukaj', karta);
  const wKolejce = (konfig.ustawienia?.do_szukania ?? []).includes(p.nazwa) || (stan.do_szukania ?? []).includes(p.nazwa);
  if (wKolejce) meta.append(znacznik('⏳ w kolejce do szukania'));
  btnSzukaj.addEventListener('click', () => akcja(btnSzukaj, `Uruchamiam szukanie „${p.nazwa}”`, async () => {
    await gh.uruchomSzukanie(p.nazwa);
    setTimeout(() => wczytaj(), 5000);
    return `Szukam „${p.nazwa}” na GitHubie – wyniki zwykle w ciągu kilku minut.`;
  }));

  const btnPauza = $('.akcja-pauza', karta);
  btnPauza.textContent = aktywny ? '⏸ Wstrzymaj' : '▶ Wznów';
  btnPauza.addEventListener('click', () => akcja(btnPauza, aktywny ? 'Wstrzymuję' : 'Wznawiam', async () => {
    await zmienKonfig(`${aktywny ? 'pauza' : 'wznów'} ${p.nazwa}`, (k) => {
      const x = k.produkty.find((y) => y.nazwa === p.nazwa);
      if (!x) return false;
      x.aktywny = !aktywny;
    });
    return aktywny ? `Wstrzymano: ${p.nazwa}` : `Wznowiono: ${p.nazwa}`;
  }));

  const btnProg = $('.akcja-prog', karta);
  btnProg.addEventListener('click', async () => {
    const d = $('#dlg-prog');
    $('.dlg-prog-nazwa', d).textContent = p.nazwa;
    d.querySelector('[name=cena]').value = p.max_cena ?? '';
    if (await zapytaj(d) !== 'zapisz') return;
    const v = d.querySelector('[name=cena]').value;
    const cena = v ? Number(v) : null;
    akcja(btnProg, 'Zapisuję próg', async () => {
      await zmienKonfig(`próg ${p.nazwa}`, (k) => {
        const x = k.produkty.find((y) => y.nazwa === p.nazwa);
        if (!x) return false;
        x.max_cena = cena;
      });
      return `${p.nazwa}: ${cena ? `próg ${zl(cena)}` : 'bez progu'}`;
    });
  });

  const btnUsun = $('.akcja-usun', karta);
  btnUsun.addEventListener('click', async () => {
    const d = $('#dlg-usun');
    $('.dlg-usun-nazwa', d).textContent = p.nazwa;
    if (await zapytaj(d) !== 'usun') return;
    akcja(btnUsun, 'Usuwam', async () => {
      await zmienKonfig(`usuń ${p.nazwa}`, (k) => {
        const i = k.produkty.findIndex((y) => y.nazwa === p.nazwa);
        if (i < 0) return false;
        k.produkty.splice(i, 1);
      });
      return `Usunięto: ${p.nazwa}`;
    });
  });

  return karta;
}

async function dodajProdukt() {
  const d = $('#dlg-produkt');
  const f = $('#form-produkt');
  f.reset();
  if (await zapytaj(d) !== 'zapisz') return;
  const nazwa = f.nazwa.value.trim();
  if (!nazwa) return;
  const cena = f.cena.value ? Number(f.cena.value) : null;
  akcja($('#btn-dodaj'), 'Dodaję', async () => {
    await zmienKonfig(`dodaj ${nazwa}`, (k) => {
      if (k.produkty.some((y) => y.nazwa.toLowerCase() === nazwa.toLowerCase())) throw new Error(`„${nazwa}” już jest na liście.`);
      k.produkty.push({
        nazwa, max_cena: cena, uzywane: f.uzywane.checked, tylko_polska: f.tylko_polska.checked, aktywny: true,
      });
      k.ustawienia.do_szukania = [...new Set([...(k.ustawienia.do_szukania ?? []), nazwa])];
    });
    return `Dodano: ${nazwa}. Wyniki zwykle w ciągu 4–8 godzin – albo kliknij „🔎 Szukaj” na jego karcie.`;
  });
}

function pokazPulpit() {
  $('#ekran-konfiguracji').hidden = true;
  $('#pulpit').hidden = false;
  wczytaj();
}

function pokazKonfiguracje() {
  $('#pulpit').hidden = true;
  $('#ekran-konfiguracji').hidden = false;
  $('#form-konfiguracja').repo.value = localStorage.getItem(KLUCZ_REPO) || DOMYSLNE_REPO;
}

function start() {
  lightDismissFallback();

  $('#form-konfiguracja').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const blad = $('#konfiguracja-blad');
    blad.textContent = '';
    const proba = new GitHub(f.token.value.trim(), f.repo.value.trim());
    try {
      await proba.plik('produkty.json');
    } catch (err) {
      blad.textContent = err.status === 401 ? 'Nieprawidłowy token.'
        : err.status === 404 || err.status === 403 ? 'Token nie ma dostępu do tego repozytorium.'
          : `Błąd: ${err.message}`;
      return;
    }
    localStorage.setItem(KLUCZ_TOKEN, proba.token);
    localStorage.setItem(KLUCZ_REPO, proba.repo);
    f.token.value = '';
    gh = proba;
    pokazPulpit();
  });

  $('#btn-odswiez').addEventListener('click', () => gh && wczytaj());
  $('#btn-dodaj').addEventListener('click', dodajProdukt);

  $('#btn-szukaj').addEventListener('click', (e) => akcja(e.currentTarget, 'Uruchamiam szukanie na GitHubie', async () => {
    await gh.uruchomSzukanie();
    setTimeout(() => wczytaj(), 5000);
    return 'Uruchomiono. Wyniki pojawią się po kilku minutach (i na Discordzie, jeśli będzie okazja).';
  }));

  $('#co-ile').addEventListener('change', (e) => {
    const h = Number(e.target.value);
    akcja(e.target, 'Zapisuję częstotliwość', async () => {
      await zmienKonfig(`co ${h} h`, (k) => { k.ustawienia.co_ile_godzin = h; });
      return `Będę szukać co ${h} h.`;
    });
  });

  $('#btn-ustawienia').addEventListener('click', async () => {
    const d = $('#dlg-ustawienia');
    $('#ust-repo').textContent = gh?.repo ?? '—';
    $('#ust-modele').textContent = (stan?.darmowe_modele ?? []).join(', ') || 'brak';
    if (await zapytaj(d) === 'wyloguj') {
      localStorage.removeItem(KLUCZ_TOKEN);
      gh = null;
      pokazKonfiguracje();
    }
  });

  if (new URLSearchParams(location.search).has('demo')) {
    gh = new GitHubDemo();
    gh.repo = 'demo';
    return pokazPulpit();
  }
  const token = localStorage.getItem(KLUCZ_TOKEN);
  if (token) {
    gh = new GitHub(token, localStorage.getItem(KLUCZ_REPO) || DOMYSLNE_REPO);
    pokazPulpit();
  } else {
    pokazKonfiguracje();
  }

  // Odświeżaj co 5 minut, gdy karta jest widoczna.
  setInterval(() => { if (gh && !document.hidden && !document.querySelector('dialog[open]')) wczytaj(); }, 5 * 60e3);
}

start();
