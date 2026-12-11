// Lokale Textanalyse: Aussagen, Schlüsselbegriffe, unscharfe Treffer, Themen.
// Läuft komplett offline, ohne Modelle.

export const CATS = {
  kritiker: { label: 'Kritiker', short: 'Kritiker', side: 'neg' },
  erfolg: { label: 'Was gut lief', short: 'Erfolge', side: 'pos' },
  glueck: { label: 'Glücksmomente', short: 'Glück', side: 'pos' },
};

const STOP = new Set(`aber alle allem allen aller alles als also am an ander andere anderen anderem anderer anderes auch auf aus bei beim bin bis bist bisschen da dabei dadurch dafür dagegen daher dahin damals damit danach dann daran darauf darum das dass dasselbe dazu dein deine deinem deinen deiner dem den denn der derer des deshalb dich die dies diese diesem diesen dieser dieses dir doch dort du durch eben echt eigentlich ein eine einem einen einer eines einfach einmal er es etwa etwas euch euer eure für gab gar gibt ganz gehabt gemacht genau gerade gewesen ging gut habe haben hab hast hat hatte hatten hätte heute hier hin hinter ich ihm ihn ihnen ihr ihre ihrem ihren ihrer im immer in ins irgendwie irgendwas ist ja jede jedem jeden jeder jedes jetzt kann kannst kein keine keinem keinen keiner können könnte mach machen macht mal man manche manchmal mehr mein meine meinem meinen meiner mich mir mit muss musste möchte nach nachdem naja nein nicht nichts noch nun nur ob oder ohne okay schon sehr sein seine seinem seinen seiner seit sich sie sind so sogar solche soll sollte sondern sozusagen sowas über um und uns unser unsere unter viel vom von vor wann war waren warum was weg weil weiter welche wem wen wenn wer werde werden wie wieder wir wird wirklich wo wollte wurde würde zu zum zur zwar zwischen also ähm äh hm halt eben quasi irgendwann total richtig wahrscheinlich vielleicht heute gestern morgen tag mittag abend früh`.split(/\s+/));

// Muster, die immer wieder auftauchen. Reihenfolge = Anzeige bei Gleichstand.
export const LEXICON = [
  { id: 'genug', label: 'Nicht gut genug', re: [/nicht (so |gut |schlau |schnell |stark |fleißig |produktiv )?genug/, /reicht (einfach )?nicht/, /ungenügend|unzulänglich|nicht gut genug/, /\bbin (so |einfach )?(schlecht|unfähig|dumm|zu langsam)/] },
  { id: 'sollte', label: 'Hätte / sollte', re: [/\bhätte\b[^.]*\b(sollen|müssen|können|machen)\b/, /\b(sollte|müsste)\b/] },
  { id: 'vergleich', label: 'Vergleich mit anderen', re: [/vergleich/, /\bandere(n)?\b[^.]*\b(besser|schneller|weiter|mehr)\b/, /alle anderen/] },
  { id: 'fehler', label: 'Fehler / Versagen', re: [/versag|fehler|vermasselt|verkackt|verbockt|falsch gemacht|gescheitert|blamiert/] },
  { id: 'aufschieben', label: 'Aufschieben', re: [/aufgeschoben|aufschieb|prokrastin|nicht angefangen|liegen ?(ge)?lassen|vor mir her/] },
  { id: 'zuwenig', label: 'Zu wenig geschafft', re: [/\bfaul\b|zu wenig|nichts geschafft|nicht geschafft|unproduktiv|nichts gemacht|zeit verschwendet/] },
  { id: 'zweifel', label: 'Selbstzweifel', re: [/zweifel|unsicher|hochstapler|kann (das|ich) (doch )?nicht|traue mir/] },
  { id: 'wieder', label: '„Schon wieder“', re: [/schon wieder|immer wieder|wie immer|jedes mal/] },
  { id: 'sorge', label: 'Sorgen / Grübeln', re: [/sorge|grübel|angst|stress|überfordert|nervös/] },
  { id: 'job', label: 'Arbeit', re: [/arbeit|\bjob|kunde|projekt|meeting|\bchef|kolleg|büro|auftrag|termin/] },
  { id: 'jobwechsel', label: 'Jobwechsel', re: [/job ?wechsel|wechsel[a-z]* (den |meinen )?job|kündig|bewerb|neue[nrs]? (job|stelle|arbeit)|vorstellungsgespräch|selbstständig/] },
  { id: 'geschafft', label: 'Etwas geschafft', re: [/(?<!nicht )(?<!nichts )(geschafft|erledigt|abgeschlossen|hinbekommen|fertig ?gemacht|durchgezogen)/] },
  { id: 'lob', label: 'Lob / Anerkennung', re: [/\blob|gelobt|anerkennung|kompliment|positives feedback|bedankt|wertschätz/] },
  { id: 'mut', label: 'Mut / Grenzen', re: [/nein gesagt|grenze|mutig|getraut|überwunden|angesprochen/] },
  { id: 'lernen', label: 'Lernen / Fortschritt', re: [/gelernt|lernen|verstanden|fortschritt|besser geworden|kurs\b/] },
  { id: 'familie', label: 'Familie / Partnerschaft', re: [/familie|\bmama|\bpapa|mutter|vater|eltern|bruder|schwester|\bkind|sohn|tochter|partner|freundin\b|\bfrau\b|\bmann\b/] },
  { id: 'freunde', label: 'Freunde', re: [/\bfreunde?n?\b|kumpel|getroffen|zusammen gesessen/] },
  { id: 'sport', label: 'Sport / Bewegung', re: [/sport|training|trainiert|joggen|gelaufen|laufen|gym|fitness|radfahr|fahrrad|schwimm|yoga|wandern/] },
  { id: 'natur', label: 'Natur / Draußen', re: [/natur|\bwald|sonne|draußen|\bsee\b|berg|\bpark\b|spazier|himmel|frische luft/] },
  { id: 'ruhe', label: 'Ruhe / Schlaf', re: [/schlaf|ausgeschlafen|müde|erhol|pause|ruhe|entspann/] },
  { id: 'genuss', label: 'Essen / Genuss', re: [/essen|gekocht|kochen|kaffee|lecker|frühstück|kuchen/] },
  { id: 'kreativ', label: 'Musik / Kreatives', re: [/musik|\blied|song|gitarre|klavier|zeichn|gemalt|kreativ|geschrieben/] },
  { id: 'verbunden', label: 'Lachen / Verbundenheit', re: [/gelacht|lachen|umarm|verbunden|nähe|dankbar/] },
  { id: 'geld', label: 'Geld', re: [/\bgeld|finanz|rechnung|gehalt|sparen|schulden/] },
];

// Whisper erfindet bei Stille gern Abspann-Sätze.
const HALLU = [/untertitel(ung)? (im auftrag|der amara|von|by)[^.]*\.?/gi, /copyright[^.]*\.?/gi, /vielen dank (fürs|für's) zu(sehen|schauen)[.!]?/gi, /swr \d{4}/gi, /\*?musik\*?/gi];
export function cleanTranscript(t) {
  let s = String(t || '');
  for (const r of HALLU) s = s.replace(r, ' ');
  return s.replace(/\s+/g, ' ').replace(/^[\s.,]+/, '').trim();
}

export function norm(s) { return String(s).toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(/[̀-ͯ]/g, ''); }
// Für Regex-Lexikon: Umlaute behalten, nur klein.
function low(s) { return String(s).toLowerCase(); }

export function splitStatements(text) {
  const out = [];
  for (let part of String(text || '').split(/(?<=[.!?;])\s+|\n+/)) {
    part = part.trim();
    if (!part) continue;
    const words = part.split(/\s+/);
    if (words.length > 28) {
      // Lange Sätze ohne Punkt (typisch beim Sprechen) an Kommas / "und dann" teilen
      const sub = part.split(/,\s+|\s+(?=und dann\b|aber\b|weil\b)/);
      let buf = '';
      for (const s of sub) { buf = buf ? buf + ', ' + s : s; if (buf.split(/\s+/).length >= 8) { out.push(buf); buf = ''; } }
      if (buf) out.push(buf);
    } else out.push(part);
  }
  return out.filter(s => /[a-zäöüß]{2}/i.test(s));
}

export function words(s) { return (low(s).match(/[a-zäöüß]+/g) || []); }

export function stem(w) {
  w = norm(w);
  if (w.length <= 4) return w;
  for (const suf of ['ungen', 'heiten', 'keiten', 'ern', 'en', 'er', 'em', 'es', 'e', 'n', 's']) {
    if (w.endsWith(suf) && w.length - suf.length >= 4) return suf === 'ungen' ? w.slice(0, -5) + 'ung' : w.slice(0, -suf.length);
  }
  return w;
}

function grams(s) { const g = new Set(); const t = ' ' + s + ' '; for (let i = 0; i < t.length - 2; i++) g.add(t.slice(i, i + 3)); return g; }
export function dice(a, b) {
  if (a === b) return 1;
  const A = grams(a), B = grams(b); let n = 0;
  for (const x of A) if (B.has(x)) n++;
  return (2 * n) / (A.size + B.size);
}

// Unscharfer Wortvergleich wie in einer Schnellerfassung:
// "heilbronn" passt zu "webprojekt heilbronn", "jobwechsel" zu "job wechseln", Tippfehler werden toleriert.
export function tokenMatch(q, t) {
  if (q.length < 3) return t === q || t.startsWith(q);
  if (t.includes(q)) return true;
  if (q.length >= 5 && t.length >= 4 && q.includes(t) && t.length >= q.length * 0.6) return true;
  const sq = stem(q), st = stem(t);
  if (sq === st) return true;
  return sq.length >= 4 && dice(sq, st) >= 0.72;
}

export function fuzzyMatch(query, text) {
  const qs = words(query).filter(w => !STOP.has(w));
  if (!qs.length) return false;
  const ts = words(text).map(norm);
  const pairs = ts.slice(1).map((t, i) => ts[i] + t);
  return qs.every(q => { q = norm(q); return ts.some(t => tokenMatch(q, t)) || (q.length >= 6 && pairs.some(p => tokenMatch(q, p))); });
}

// Aussagen aus Einträgen sammeln
export function statementsOf(entries) {
  const out = [];
  for (const e of entries) {
    if (!e.text) continue;
    splitStatements(e.text).forEach((s, i) => out.push({ key: e.id + ':' + i, entryId: e.id, cat: e.cat, day: e.day, text: s }));
  }
  return out;
}

function themeEntry(label, kind) { return { label, kind, items: [], by: { kritiker: 0, erfolg: 0, glueck: 0 }, days: new Set() }; }
function add(th, st) { th.items.push(st); th.by[st.cat] = (th.by[st.cat] || 0) + 1; th.days.add(st.day); }

export function findThemes(stmts, userThemes = []) {
  const themes = [];
  // 1) Eigene Themen (unscharf)
  for (const u of userThemes) {
    const th = themeEntry(u, 'eigen');
    for (const st of stmts) if (fuzzyMatch(u, st.text)) add(th, st);
    themes.push(th);
  }
  // 2) Muster-Lexikon
  for (const lx of LEXICON) {
    const th = themeEntry(lx.label, 'muster');
    for (const st of stmts) { const l = low(st.text); if (lx.re.some(r => r.test(l))) add(th, st); }
    if (th.items.length) themes.push(th);
  }
  // 3) Automatisch: wiederkehrende Begriffe (inkl. Wortpaare, zusammengezogen: "job wechseln" = "jobwechsel")
  const terms = new Map(); // key -> {surf: Map, keys:Set(stmtKey)}
  const note = (key, surf, st) => {
    let t = terms.get(key); if (!t) terms.set(key, t = { key, surf: new Map(), sts: new Map() });
    t.surf.set(surf, (t.surf.get(surf) || 0) + 1); t.sts.set(st.key, st);
  };
  for (const st of stmts) {
    const ws = words(st.text);
    const content = ws.map((w, i) => ({ w, i })).filter(x => !STOP.has(x.w) && x.w.length >= 3);
    for (const { w } of content) if (w.length >= 4) note(stem(w), w, st);
    for (let k = 0; k < content.length - 1; k++) {
      const a = content[k], b = content[k + 1];
      if (b.i !== a.i + 1) continue;
      note(stem(a.w) + stem(b.w), a.w + ' ' + b.w, st);
    }
  }
  let list = [...terms.values()].filter(t => t.sts.size >= 2);
  // ähnliche Begriffe zusammenführen (Teilwort oder Trigramm-Ähnlichkeit)
  list.sort((a, b) => b.sts.size - a.sts.size || b.key.length - a.key.length);
  const groups = [];
  for (const t of list) {
    const g = groups.find(g => g.keys.some(k => (k.length >= 5 && t.key.length >= 5 && (k.includes(t.key) || t.key.includes(k))) || dice(k, t.key) >= 0.8));
    if (g) { g.keys.push(t.key); for (const [s, n] of t.surf) g.surf.set(s, (g.surf.get(s) || 0) + n); for (const [k, v] of t.sts) g.sts.set(k, v); }
    else groups.push({ keys: [t.key], surf: new Map(t.surf), sts: new Map(t.sts) });
  }
  const covered = themes.map(th => new Set(th.items.map(i => i.key)));
  for (const g of groups) {
    if (g.sts.size < 2) continue;
    const ids = [...g.sts.keys()];
    if (covered.some(c => ids.every(k => c.has(k)) && c.size <= ids.length + 1)) continue;
    const surf = [...g.surf.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0][0];
    const th = themeEntry(surf.charAt(0).toUpperCase() + surf.slice(1), 'begriff');
    for (const st of g.sts.values()) add(th, st);
    themes.push(th);
  }
  for (const th of themes) th.count = th.items.length;
  return themes;
}

// Bilanz pro Tag: Einträge Kritiker gegen Erfolge + Glück
export function balance(entries) {
  const days = new Map();
  for (const e of entries) {
    let d = days.get(e.day); if (!d) days.set(e.day, d = { day: e.day, kritiker: 0, erfolg: 0, glueck: 0 });
    d[e.cat]++;
  }
  const list = [...days.values()].sort((a, b) => b.day.localeCompare(a.day));
  const sum = { kritiker: 0, erfolg: 0, glueck: 0 };
  for (const d of list) { d.neg = d.kritiker; d.pos = d.erfolg + d.glueck; for (const k in sum) sum[k] += d[k]; }
  sum.neg = sum.kritiker; sum.pos = sum.erfolg + sum.glueck;
  return { days: list, sum };
}

// Gruppen ähnlicher Aussagen aus Embeddings (optional)
export function clusterVectors(stmts, vecs, thr = 0.62) {
  const cl = [];
  stmts.forEach((st, i) => {
    const v = vecs[i]; if (!v) return;
    let best = null, bs = thr;
    for (const c of cl) { let s = 0; for (let k = 0; k < v.length; k++) s += v[k] * c.cent[k]; if (s > bs) { bs = s; best = c; } }
    if (best) {
      best.items.push(st); const n = best.items.length;
      for (let k = 0; k < v.length; k++) best.sum[k] += v[k];
      let len = 0; for (let k = 0; k < v.length; k++) len += best.sum[k] ** 2; len = Math.sqrt(len) || 1;
      best.cent = best.sum.map(x => x / len); best.n = n;
    } else cl.push({ items: [st], sum: Array.from(v), cent: Array.from(v) });
  });
  return cl.filter(c => c.items.length >= 2).sort((a, b) => b.items.length - a.items.length);
}
