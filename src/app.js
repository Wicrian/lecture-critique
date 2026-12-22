import { getKeyInfo, listGroups, fetchRecentReadings, fetchFulltext, listCollections, listCollectionItems, loadReading } from './zotero.js';
import { matchCriteria, annotationText, buildChallenge, unhighlightedCandidates, journalStats, truncate } from './logic.js';

// ---------- Stockage (uniquement dans ce navigateur) ----------
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const S = {
  key: localStorage.getItem('lc.key') || '',
  userId: load('lc.userId', null),
  profile: load('lc.profile', { question: '', criteria: [] }), // critères : {id, kind, text}
  tags: load('lc.tags', {}),       // annotation → intrigant | pertinent | les-deux
  drafts: load('lc.drafts', {}),   // pièce jointe → {decision, reason}
  journal: load('lc.journal', []),
};
const persist = () => { save('lc.profile', S.profile); save('lc.tags', S.tags); save('lc.drafts', S.drafts); save('lc.journal', S.journal); };

let view = S.key ? 'lire' : 'reglages';
let readings = null, loading = false, error = '', current = null, diag = [];
let libs = [], collections = [], items = null, mode = 'collection', busy = '';
const sel = load('lc.sel', { lib: 0, col: '' });
const ui = { challenge: null, candidates: null, candidatesMsg: '' };

// ---------- Petit utilitaire DOM (jamais d'innerHTML : le texte de Zotero reste du texte) ----------
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(kid));
  return el;
}
const go = (v) => { view = v; current = null; ui.challenge = null; ui.candidates = null; render(); window.scrollTo(0, 0); };

// ---------- Zotero ----------
async function refresh() {
  loading = true; error = ''; diag = []; render();
  try {
    const info = await getKeyInfo(S.key);
    S.userId = info.userID; save('lc.userId', S.userId);
    if (info.access) {
      const a = info.access;
      diag.push(`Clé reconnue (utilisateur ${info.userID}). Accès à ta bibliothèque personnelle : ${a.user?.library ? 'oui' : 'NON'}. Accès aux groupes : ${a.groups ? 'oui' : 'non'}.`);
    }
    libs = [{ label: 'Bibliothèque personnelle', prefix: `/users/${info.userID}` }];
    try { for (const g of await listGroups(info.userID, S.key)) libs.push({ label: g.data?.name ?? `Groupe ${g.id}`, prefix: `/groups/${g.id}` }); }
    catch (e) { diag.push(`Groupes : ${e.message}`); }
    if (!libs[sel.lib]) sel.lib = 0;
    readings = [];
    for (const lib of libs) {
      try {
        const r = await fetchRecentReadings(lib.prefix, S.key, lib.label);
        readings.push(...r.readings);
        diag.push(`${lib.label} : ${r.annotationCount} annotation(s) trouvée(s).`);
      } catch (e) { diag.push(`${lib.label} : erreur — ${e.message}`); }
    }
    readings.sort((a, b) => b.lastModified.localeCompare(a.lastModified));
  } catch (e) { error = e.message || String(e); }
  loading = false; render();
  if (libs.length) await loadCollections();
}

async function loadCollections() {
  try { collections = await listCollections(libs[sel.lib].prefix, S.key); } catch (e) { error = e.message; collections = []; }
  if (sel.col && !collections.some((c) => c.key === sel.col)) sel.col = '';
  save('lc.sel', sel); items = null; render();
  if (sel.col) await loadItems();
}
async function loadItems() {
  busy = 'Lecture de la collection…'; items = null; render();
  try { items = await listCollectionItems(libs[sel.lib].prefix, S.key, sel.col); error = ''; } catch (e) { error = e.message; items = []; }
  busy = ''; render();
}
async function openItem(it) {
  busy = 'Ouverture…'; render();
  try { current = await loadReading(it.prefix, S.key, it); error = ''; } catch (e) { error = e.message; }
  busy = ''; ui.challenge = null; ui.candidates = null; ui.candidatesMsg = ''; render(); window.scrollTo(0, 0);
}

// ---------- Vues ----------
function Nav() {
  const items = [['lire', 'Lire'], ['criteres', 'Mes critères'], ['journal', 'Journal'], ['reglages', 'Réglages']];
  return items.map(([id, label]) => h('button', { 'aria-current': view === id ? 'page' : null, onclick: () => go(id) }, label));
}

function Reglages() {
  const input = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Clé API Zotero (lecture seule)', value: S.key });
  return h('div', {},
    h('h2', {}, 'Connexion à Zotero'),
    h('p', {}, 'Crée une clé sur ', h('b', {}, 'zotero.org/settings/keys/new'), ' et coche ', h('b', {}, 'uniquement'), ' l’accès en lecture à ta bibliothèque personnelle. Cet outil n’écrit jamais dans Zotero.'),
    h('label', {}, 'Clé API'), input,
    h('div', { class: 'row' },
      h('button', { class: 'primary', onclick: async () => {
        S.key = input.value.trim(); S.userId = null; readings = null; localStorage.setItem('lc.key', S.key); localStorage.removeItem('lc.userId');
        if (!S.key) return;
        view = 'lire'; await refresh();
      } }, 'Se connecter'),
      S.key && h('button', { onclick: () => { S.key = ''; S.userId = null; readings = null; localStorage.removeItem('lc.key'); localStorage.removeItem('lc.userId'); render(); } }, 'Oublier la clé')),
    h('div', { class: 'card' },
      h('h3', {}, 'Où vont tes données ?'),
      h('p', { class: 'mute' }, 'La clé, tes critères, tes décisions et ton journal restent dans ce navigateur (stockage local). Les seuls appels réseau vont à api.zotero.org, en lecture. Aucune IA, aucun autre service : la page l’interdit elle-même (politique de sécurité du navigateur).')));
}

function Criteres() {
  const q = h('textarea', { placeholder: 'Ta question de recherche, en une ou deux phrases.' }); q.value = S.profile.question;
  q.addEventListener('input', () => { S.profile.question = q.value; persist(); });
  const add = (kind) => {
    const inp = h('input', { type: 'text', placeholder: kind === 'inclusion' ? 'Ex. : étudie l’effet de la lecture sur la compréhension' : 'Ex. : population hors milieu scolaire' });
    return h('div', { class: 'row' }, inp, h('button', { onclick: () => {
      if (!inp.value.trim()) return;
      S.profile.criteria.push({ id: crypto.randomUUID(), kind, text: inp.value.trim() }); persist(); render();
    } }, 'Ajouter'));
  };
  const list = (kind) => h('ul', { class: 'plain' }, S.profile.criteria.filter((c) => c.kind === kind).map((c) =>
    h('li', { class: 'card row' }, h('span', {}, c.text), h('button', { 'aria-label': 'Retirer ce critère', onclick: () => { S.profile.criteria = S.profile.criteria.filter((x) => x.id !== c.id); persist(); render(); } }, '✕'))));
  return h('div', {},
    h('h2', {}, 'Ta question et tes critères'),
    h('p', { class: 'mute' }, 'Écris-les toi-même : ils servent de repère pendant la lecture. L’outil ne les modifie jamais.'),
    h('label', {}, 'Question de recherche'), q,
    h('h3', {}, 'Critères d’inclusion'), list('inclusion'), add('inclusion'),
    h('h3', {}, 'Critères d’exclusion'), list('exclusion'), add('exclusion'));
}

function Lire() {
  if (!S.key) return h('p', {}, 'Commence par te connecter à Zotero dans les Réglages.');
  if (loading) return h('p', {}, 'Lecture de Zotero…');
  if (current) return Article(current);
  const modeBtn = (m, label) => h('button', { 'aria-pressed': String(mode === m), onclick: () => { mode = m; render(); } }, label);
  return h('div', {},
    h('details', { open: S.journal.length === 0 }, h('summary', {}, 'Comment ça marche ?'),
      h('ol', {},
        h('li', {}, 'Dans « Mes critères », écris ta question de recherche et tes critères.'),
        h('li', {}, 'Ici, choisis la collection Zotero de ton projet, puis un texte à lire. Lis-le et surligne dans l’app Zotero, comme d’habitude.'),
        h('li', {}, 'Reviens ici (après synchronisation de Zotero) : écris ta décision et ta raison, classe tes surlignages, puis demande un challenge.'))),
    h('div', { class: 'row' }, modeBtn('collection', 'Mes textes (par collection)'), modeBtn('recent', 'Récemment annotés'), h('button', { onclick: refresh }, '↻ Actualiser')),
    error && h('p', { class: 'err' }, error),
    busy && h('p', { class: 'mute' }, busy),
    mode === 'collection' ? Collections() : Recent());
}

function Collections() {
  if (!libs.length) return h('button', { class: 'primary', onclick: refresh }, 'Charger ma bibliothèque');
  const libSel = h('select', { 'aria-label': 'Bibliothèque' }, libs.map((l, i) => h('option', { value: i, selected: i === sel.lib }, l.label)));
  libSel.addEventListener('change', () => { sel.lib = +libSel.value; sel.col = ''; loadCollections(); });
  const colSel = h('select', { 'aria-label': 'Collection' }, h('option', { value: '' }, '— choisis ta collection —'), collections.map((c) => h('option', { value: c.key, selected: c.key === sel.col }, c.name)));
  colSel.addEventListener('change', () => { sel.col = colSel.value; save('lc.sel', sel); if (sel.col) loadItems(); else { items = null; render(); } });
  return h('div', {},
    libs.length > 1 && h('div', {}, h('label', {}, 'Bibliothèque'), libSel),
    h('label', {}, 'Collection de ton projet'), colSel,
    sel.col && items && items.length === 0 && !busy && h('p', {}, 'Cette collection est vide (ou ne contient que des notes).'),
    items && h('p', { class: 'mute' }, `${items.length} document(s). Touche un texte pour le travailler ici.`),
    (items ?? []).map((it) => h('button', { class: 'card', onclick: () => openItem(it) },
      h('b', {}, it.title), h('div', { class: 'mute' }, [it.authors, it.year].filter(Boolean).join(' · '), it.itemType === 'attachment' ? ' · PDF seul (sans fiche)' : ''))));
}

function Recent() {
  return h('div', {},
    h('p', { class: 'mute' }, 'Les PDF où tu as surligné ou commenté récemment (toutes bibliothèques). Zotero doit avoir synchronisé depuis ton iPad.'),
    readings && readings.length === 0 && !error && h('p', { class: 'notice' }, 'Aucune annotation trouvée. Dans Zotero (iPad), appuie sur la synchronisation, attends la fin, puis reviens ici et appuie sur « Actualiser ».'),
    diag.length > 0 && h('details', {}, h('summary', { class: 'mute' }, 'Ce que l’outil a vu dans Zotero'), h('ul', {}, diag.map((d) => h('li', { class: 'mute' }, d)))),
    (readings ?? []).map((r) => h('button', { class: 'card', onclick: () => { current = r; ui.challenge = null; ui.candidates = null; ui.candidatesMsg = ''; render(); window.scrollTo(0, 0); } },
      h('b', {}, r.title), h('div', { class: 'mute' }, [r.authors, r.year].filter(Boolean).join(' · '), ` — ${r.annotations.length} annotation(s)`, r.library && r.prefix.startsWith('/groups') ? ` · groupe : ${r.library}` : ''))));
}

function Article(r) {
  const draft = S.drafts[r.attachmentKey] ?? (S.drafts[r.attachmentKey] = { decision: '', reason: '' });
  const crit = S.profile.criteria;
  const canChallenge = () => draft.decision && draft.reason.trim();
  const decisionBtn = (val, label) => h('button', { 'aria-pressed': String(draft.decision === val), onclick: () => { draft.decision = val; persist(); render(); } }, label);
  const reason = h('textarea', { placeholder: 'Pourquoi ? Dans tes mots, avant de demander quoi que ce soit.' }); reason.value = draft.reason;
  reason.addEventListener('input', () => { draft.reason = reason.value; persist(); const b = document.getElementById('btn-challenge'); if (b) b.disabled = !canChallenge(); });

  return h('div', {},
    h('button', { onclick: () => { current = null; ui.challenge = null; render(); } }, '← Retour'),
    r.annotations.length === 0 && h('p', { class: 'notice' }, 'Aucune annotation trouvée sur ce texte. Si tu viens de surligner, laisse Zotero se synchroniser puis rouvre-le. Tu peux quand même écrire ta position.'),
    h('h2', {}, r.title), h('div', { class: 'mute' }, [r.authors, r.year].filter(Boolean).join(' · ')),
    S.profile.question && h('div', { class: 'card sticky-q' }, h('span', { class: 'mute' }, 'Ta question : '), S.profile.question),
    h('h3', {}, '1. Ta position'),
    h('div', { class: 'row' }, decisionBtn('oui', 'Oui'), decisionBtn('peut-être', 'Peut-être'), decisionBtn('non', 'Non')),
    reason,
    h('h3', {}, `2. Tes surlignages (${r.annotations.length})`),
    h('p', { class: 'mute' }, 'Classe chacun : « intrigant » = ça m’attire ; « pertinent » = ça répond à ma question. Les deux, c’est permis.'),
    r.annotations.map((a) => Annot(a, crit)),
    h('h3', {}, '3. Passages que tu n’as pas surlignés (facultatif)'),
    Candidates(r),
    h('h3', {}, '4. Challenge'),
    h('div', { class: 'row' },
      h('button', { id: 'btn-challenge', class: 'primary', disabled: !canChallenge(), onclick: () => {
        ui.challenge = { qs: buildChallenge({ decision: draft.decision, reason: draft.reason, criteria: crit, annotations: r.annotations, tags: S.tags }), saved: false };
        render();
      } }, 'Challenge-moi'),
      h('button', { disabled: !canChallenge(), onclick: () => { addJournal(r, draft, null); render(); alert('Décision enregistrée dans le journal.'); } }, 'Enregistrer sans challenge')),
    !canChallenge() && h('p', { class: 'mute' }, 'Le challenge s’ouvre quand tu as pris position et écrit ta raison : d’abord ta pensée, ensuite le questionnement.'),
    ui.challenge && Challenge(r, draft));
}

function Annot(a, crit) {
  const matches = matchCriteria(annotationText(a), crit);
  const tagBtn = (val, label) => h('button', { 'aria-pressed': String(S.tags[a.key] === val), onclick: () => { S.tags[a.key] = S.tags[a.key] === val ? undefined : val; persist(); render(); } }, label);
  return h('div', { class: 'card' },
    a.text && h('div', { class: 'hl quote' }, '« ' + a.text + ' »'),
    a.comment && h('div', {}, h('b', {}, 'Ton commentaire : '), a.comment),
    h('div', { class: 'mute' }, a.page ? `p. ${a.page}` : '', a.type === 'image' ? ' (image)' : ''),
    matches.length > 0 && h('div', { class: 'row' }, h('span', { class: 'mute' }, 'Ressemble à : '), matches.map((m) => h('span', { class: 'tag' }, `${m.criterion.kind === 'exclusion' ? '⊘ ' : ''}${truncate(m.criterion.text, 40)}`))),
    h('div', { class: 'row' }, tagBtn('intrigant', 'Intrigant'), tagBtn('pertinent', 'Pertinent'), tagBtn('les-deux', 'Les deux')));
}

function Candidates(r) {
  return h('div', {},
    h('button', { onclick: async () => {
      ui.candidatesMsg = 'Recherche…'; render();
      try {
        const text = await fetchFulltext(r.prefix, S.key, r.attachmentKey);
        if (!text) { ui.candidates = []; ui.candidatesMsg = 'Zotero n’a pas de texte intégral indexé pour ce PDF (cela dépend de l’indexation côté Zotero). Rien à comparer.'; }
        else { ui.candidates = unhighlightedCandidates(text, r.annotations, S.profile.criteria); ui.candidatesMsg = ui.candidates.length ? '' : 'Aucun passage non surligné ne ressemble nettement à tes critères d’inclusion.'; }
      } catch (e) { ui.candidates = []; ui.candidatesMsg = e.message; }
      render();
    } }, 'Chercher dans le texte intégral'),
    ui.candidatesMsg && h('p', { class: 'mute' }, ui.candidatesMsg),
    ui.candidates?.length > 0 && h('div', {}, h('p', { class: 'notice' }, 'Indice basé sur des mots communs, il peut se tromper. À toi de juger si ces passages comptent.'),
      ui.candidates.map((c) => h('div', { class: 'card' }, h('div', { class: 'quote' }, '« ' + c.text + ' »'), h('div', { class: 'mute' }, 'Ressemble à : ' + c.criterion.text)))));
}

function Challenge(r, draft) {
  const ch = ui.challenge;
  const note = h('textarea', { placeholder: 'Facultatif : ce qui t’a convaincu ou non.' });
  const newDec = h('select', {}, h('option', { value: '' }, '— choisis —'), ['oui', 'peut-être', 'non'].filter((d) => d !== draft.decision).map((d) => h('option', { value: d }, d)));
  const changeBtn = h('button', { disabled: true, onclick: () => finish(true) }, 'Je change d’avis');
  newDec.addEventListener('change', () => { changeBtn.disabled = !newDec.value; });
  const finish = (changed) => {
    addJournal(r, draft, { changed, newDecision: changed ? newDec.value : draft.decision, note: note.value.trim() }, ch.qs);
    if (changed) draft.decision = newDec.value;
    ch.saved = true; persist(); render();
  };
  return h('div', {},
    h('p', { class: 'notice' }, 'Ces questions sont là pour t’aider à tester ta décision, pas pour la prendre. Tu n’as pas à te justifier auprès de l’outil.'),
    ch.qs.map((x) => h('div', { class: 'card q' }, h('div', {}, x.q), h('div', { class: 'mute' }, 'Pourquoi cette question : ' + x.why))),
    ch.saved ? h('p', {}, '✓ Enregistré dans ton journal.') : h('div', {},
      h('h3', {}, 'Et maintenant ?'), note,
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => finish(false) }, 'Je maintiens ma décision'),
        h('span', {}, 'ou je change pour :'), newDec, changeBtn)));
}

function addJournal(r, draft, after, qs = null) {
  S.journal.unshift({ id: crypto.randomUUID(), at: new Date().toISOString(), attachmentKey: r.attachmentKey, title: r.title,
    decision: draft.decision, reason: draft.reason.trim(), questions: qs?.map((x) => x.q) ?? [], after });
  persist();
}

function Journal() {
  const st = journalStats(S.journal);
  const exportJson = () => {
    const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(S.journal, null, 2)], { type: 'application/json' })), download: 'journal-lecture-critique.json' });
    document.body.append(a); a.click(); a.remove();
  };
  return h('div', {},
    h('h2', {}, 'Ton journal'),
    h('p', { class: 'mute' }, `${st.total} décision(s) · ${st.challenged} challengée(s) · ${st.kept} maintenue(s) · ${st.changed} modifiée(s) après réflexion.`),
    h('div', { class: 'row' }, h('button', { onclick: exportJson, disabled: !S.journal.length }, 'Exporter (JSON)')),
    S.journal.length === 0 && h('p', {}, 'Rien pour l’instant.'),
    S.journal.map((j) => h('div', { class: 'card' },
      h('b', {}, j.title), h('div', { class: 'mute' }, new Date(j.at).toLocaleString('fr-CA')),
      h('div', {}, h('b', {}, j.decision), ' — ', j.reason),
      j.after && h('div', { class: 'mute' }, j.after.changed ? `Changé pour « ${j.after.newDecision} » après le challenge.` : 'Maintenu après le challenge.', j.after.note ? ' Note : ' + j.after.note : ''))));
}

function render() {
  document.getElementById('nav').replaceChildren(...Nav());
  const views = { lire: Lire, criteres: Criteres, journal: Journal, reglages: Reglages };
  document.getElementById('app').replaceChildren(views[view]());
}

render();
if (S.key && view === 'lire') refresh();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
