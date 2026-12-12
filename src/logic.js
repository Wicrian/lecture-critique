// Logique pure (aucun accès réseau ni navigateur) : testée avec `npm test`.
// Aucune IA ici : des règles explicites et lisibles. L'outil pose des questions,
// il ne rend jamais de verdict.

const STOP = new Set(('le la les un une des du de d l et ou en au aux ce ces cet cette que qui quoi dont ' +
  'pour par sur sous dans avec sans est sont etre ete a ont il elle ils elles on nous vous se sa son ses ' +
  'chez entre vers selon lors comme aussi leur leurs plus moins tres pas ne ni mais donc car si the of and or to in on for with without is are ' +
  'was were be been a an that this these those it its as at by from not but').split(' '));

export const normalize = (s) =>
  String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Racines grossières (6 premières lettres) : suffit pour rapprocher « apprentissage » et « apprendre ». */
export function stems(text) {
  const out = new Set();
  for (const w of normalize(text).split(/[^a-z0-9]+/)) {
    if (w.length < 3 || STOP.has(w)) continue;
    out.add(w.slice(0, 6));
  }
  return out;
}

/** Part des racines du critère retrouvées dans le texte (0 à 1) + mots communs. */
export function overlap(text, criterionText) {
  const c = stems(criterionText);
  if (c.size === 0) return { score: 0, shared: [] };
  const t = stems(text);
  const shared = [...c].filter((x) => t.has(x));
  return { score: shared.length / c.size, shared };
}

export const MATCH_THRESHOLD = 0.34;

/** Critères auxquels un texte ressemble (indice lexical, pas une preuve). */
export function matchCriteria(text, criteria, threshold = MATCH_THRESHOLD) {
  return criteria
    .map((c) => ({ criterion: c, ...overlap(text, c.text) }))
    .filter((m) => m.score >= threshold)
    .sort((a, b) => b.score - a.score);
}

/** Texte d'une annotation = surlignage + commentaire. */
export const annotationText = (a) => [a.text, a.comment].filter(Boolean).join(' — ');

/**
 * Passages du texte intégral qui ressemblent à un critère d'inclusion
 * mais qui ne recoupent aucun surlignage.
 */
export function unhighlightedCandidates(fulltext, annotations, criteria, { max = 5, minScore = 0.5 } = {}) {
  const inclusion = criteria.filter((c) => c.kind === 'inclusion');
  if (!fulltext || inclusion.length === 0) return [];
  const marks = annotations.map((a) => normalize(a.text).replace(/\s+/g, ' ').trim().slice(0, 40)).filter((x) => x.length > 12);
  const out = [];
  for (const raw of String(fulltext).split(/(?<=[.!?])\s+/)) {
    const s = raw.replace(/\s+/g, ' ').trim();
    if (s.length < 60 || s.length > 400) continue;
    const n = normalize(s).replace(/\s+/g, ' ');
    if (marks.some((m) => n.includes(m))) continue;
    const best = inclusion.map((c) => ({ c, ...overlap(s, c.text) })).sort((a, b) => b.score - a.score)[0];
    if (best.score >= minScore) out.push({ text: s, criterion: best.c, score: best.score });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, max);
}

/**
 * Questions de « challenge ». Règles :
 *  - refuse de s'exécuter tant que la personne n'a pas écrit sa position et sa raison ;
 *  - pose des questions, jamais de verdict ;
 *  - chaque question dit pourquoi elle est posée (transparence).
 * @returns {{q:string, why:string}[]}
 */
export function buildChallenge({ decision, reason, criteria = [], annotations = [], tags = {} }) {
  if (!decision || !String(reason ?? '').trim()) return null; // d'abord TA position
  const qs = [];
  const r = String(reason).trim();
  const add = (q, why) => qs.push({ q, why });

  if (r.length < 40)
    add('Ta raison tient en quelques mots. Peux-tu la formuler en une ou deux phrases complètes, comme si tu l’expliquais à quelqu’un qui n’a pas lu l’article ?',
      `Ta raison fait ${r.length} caractères.`);

  const inc = criteria.filter((c) => c.kind === 'inclusion');
  const exc = criteria.filter((c) => c.kind === 'exclusion');
  const evidence = [r, ...annotations.map(annotationText)].join(' ');

  for (const c of inc) {
    if (overlap(evidence, c.text).score < MATCH_THRESHOLD)
      add(`Ton critère d’inclusion « ${c.text} » n’apparaît ni dans ta raison ni dans tes surlignages. Où le vois-tu dans l’article, ou est-ce qu’il n’est pas rempli ?`,
        'Aucun recoupement de mots entre ce critère et ce que tu as écrit ou surligné (indice lexical : tu peux très bien avoir raison).');
  }

  if (decision === 'oui') {
    for (const c of exc) {
      const hit = annotations.find((a) => overlap(annotationText(a), c.text).score >= MATCH_THRESHOLD);
      if (hit)
        add(`Tu inclus, mais un de tes surlignages ressemble à ton critère d’exclusion « ${c.text} » : « ${truncate(hit.text, 140)} ». Est-ce que ça change quelque chose ?`,
          'Un surlignage recoupe un critère d’exclusion.');
    }
  }
  if (decision === 'non') {
    const hits = inc.filter((c) => annotations.some((a) => overlap(annotationText(a), c.text).score >= MATCH_THRESHOLD));
    if (hits.length)
      add(`Tu exclus, mais certains surlignages ressemblent à ton critère « ${hits[0].text} ». Qu’est-ce qui l’emporte sur eux dans ta décision ?`,
        'Un surlignage recoupe un critère d’inclusion.');
  }

  const marked = annotations.map((a) => tags[a.key]).filter(Boolean);
  const intrigue = marked.filter((t) => t === 'intrigant').length;
  const pertinent = marked.filter((t) => t === 'pertinent' || t === 'les-deux').length;
  if (decision === 'oui' && annotations.length > 0 && pertinent === 0)
    add('Tu inclus, mais aucun de tes surlignages n’est marqué « pertinent ». Sur quel passage précis repose ta décision ?',
      'Aucun surlignage classé pertinent.');
  if (intrigue > pertinent && intrigue >= 2)
    add(`Tu as classé plus de surlignages « intrigants » (${intrigue}) que « pertinents » (${pertinent}). Y a-t-il une idée à mettre dans ta file « à explorer plus tard » plutôt que dans ta décision ?`,
      'Plus de surlignages intrigants que pertinents.');
  if (annotations.length === 0)
    add('Tu n’as encore rien surligné sur cet article. Sur quoi appuies-tu ta décision : le résumé, une section précise, ton souvenir ?',
      'Aucune annotation trouvée dans Zotero (as-tu laissé Zotero se synchroniser ?).');

  // Questions de fond, toujours posées (en dernier).
  add('Quel serait le meilleur argument pour prendre la décision inverse ?', 'Question constante : tester sa propre position.');
  add('Qu’est-ce qui, dans l’article, te ferait changer d’avis ?', 'Question constante : rendre ta décision falsifiable.');
  return qs;
}

export const truncate = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** Journal : proportion de décisions maintenues après un challenge. */
export function journalStats(journal) {
  const done = journal.filter((j) => j.after);
  const changed = done.filter((j) => j.after.changed).length;
  return { challenged: done.length, changed, kept: done.length - changed, total: journal.length };
}
