// Accès en LECTURE SEULE à l'API web de Zotero. Aucune écriture n'est faite.
const BASE = 'https://api.zotero.org';

async function call(path, key, { allow404 = false } = {}) {
  const res = await fetch(BASE + path, { headers: { 'Zotero-API-Key': key, 'Zotero-API-Version': '3' } });
  if (allow404 && res.status === 404) return null;
  if (res.status === 403 || res.status === 401) throw new Error('Clé Zotero refusée (vérifie qu’elle donne accès en lecture à ta bibliothèque).');
  if (res.status === 429) throw new Error('Zotero demande de ralentir : réessaie dans une minute.');
  if (!res.ok) {
    const body = (await res.text().catch(() => '')).trim().slice(0, 160);
    throw new Error(`Zotero a répondu ${res.status} pour ${path.replace(/[?].*$/, '')}${body ? ` — ${body}` : ''}`);
  }
  return res.json();
}

/** Informations sur la clé : identifiant de l'utilisateur et accès accordés. */
export const getKeyInfo = (key) => call(`/keys/${encodeURIComponent(key)}`, key);

/** Groupes accessibles avec cette clé. */
export const listGroups = (userId, key) => call(`/users/${userId}/groups`, key);

/**
 * Groupe les annotations les plus récentes d'une bibliothèque par pièce jointe (PDF).
 * prefix : `/users/123` ou `/groups/456`.
 */
export async function fetchRecentReadings(prefix, key, libraryLabel = '') {
  const anns = await call(`${prefix}/items?itemType=annotation&sort=dateModified&direction=desc&limit=100`, key);
  const byAtt = new Map();
  for (const a of anns) {
    const d = a.data;
    const list = byAtt.get(d.parentItem) ?? [];
    list.push({
      key: d.key, type: d.annotationType, text: d.annotationText ?? '', comment: d.annotationComment ?? '',
      color: d.annotationColor ?? '', page: d.annotationPageLabel ?? '', modified: d.dateModified,
    });
    byAtt.set(d.parentItem, list);
  }
  const attKeys = [...byAtt.keys()].slice(0, 20);
  if (attKeys.length === 0) return { readings: [], annotationCount: anns.length };
  const atts = await call(`${prefix}/items?itemKey=${attKeys.join(',')}`, key);
  const parentKeys = [...new Set(atts.map((a) => a.data.parentItem).filter(Boolean))];
  const parents = parentKeys.length ? await call(`${prefix}/items?itemKey=${parentKeys.join(',')}`, key) : [];
  const pById = new Map(parents.map((p) => [p.data.key, p.data]));
  const readings = atts.map((att) => {
    const p = pById.get(att.data.parentItem);
    const creators = (p?.creators ?? []).slice(0, 2).map((c) => c.lastName || c.name).filter(Boolean).join(', ');
    return {
      attachmentKey: att.data.key, prefix, library: libraryLabel,
      title: p?.title || att.data.title || att.data.filename || '(sans titre)',
      authors: creators, year: (p?.date ?? '').match(/\d{4}/)?.[0] ?? '',
      annotations: (byAtt.get(att.data.key) ?? []).sort((a, b) => (a.page || '').localeCompare(b.page || '', undefined, { numeric: true })),
      lastModified: byAtt.get(att.data.key)?.[0]?.modified ?? '',
    };
  }).sort((a, b) => b.lastModified.localeCompare(a.lastModified));
  return { readings, annotationCount: anns.length };
}

/** Texte intégral indexé par Zotero, s'il existe (sinon null). */
export async function fetchFulltext(prefix, key, attachmentKey) {
  const r = await call(`${prefix}/items/${attachmentKey}/fulltext`, key, { allow404: true });
  return r?.content ?? null;
}

// ---------- Parcourir une collection (les textes de ton projet) ----------
const authorsOf = (d) => (d.creators ?? []).slice(0, 2).map((c) => c.lastName || c.name).filter(Boolean).join(', ');
const yearOf = (d) => (d.date ?? '').match(/\d{4}/)?.[0] ?? '';
const mapAnnotation = (d) => ({
  key: d.key, type: d.annotationType, text: d.annotationText ?? '', comment: d.annotationComment ?? '',
  color: d.annotationColor ?? '', page: d.annotationPageLabel ?? '', modified: d.dateModified,
});

/** Collections d'une bibliothèque, avec leur chemin complet (« Revue › PubMed »). */
export async function listCollections(prefix, key) {
  const all = [];
  for (let start = 0; start < 500; start += 100) {
    const r = await call(`${prefix}/collections?limit=100&start=${start}`, key);
    all.push(...r);
    if (r.length < 100) break;
  }
  const by = new Map(all.map((c) => [c.data.key, c.data]));
  const path = (c, depth = 0) => (c.parentCollection && by.get(c.parentCollection) && depth < 8 ? path(by.get(c.parentCollection), depth + 1) + ' › ' : '') + c.name;
  return all.map((c) => ({ key: c.data.key, name: path(c.data) })).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** Documents de premier niveau d'une collection (articles, livres, PDF seuls). */
export async function listCollectionItems(prefix, key, collectionKey) {
  const all = [];
  for (let start = 0; start < 500; start += 100) {
    const r = await call(`${prefix}/collections/${collectionKey}/items/top?limit=100&start=${start}&sort=title`, key);
    all.push(...r);
    if (r.length < 100) break;
  }
  return all.filter((i) => i.data.itemType !== 'note').map((i) => ({
    key: i.data.key, itemType: i.data.itemType,
    title: i.data.title || i.data.filename || '(sans titre)', authors: authorsOf(i.data), year: yearOf(i.data), prefix,
  }));
}

/** Enfants d'un document (pièces jointes, annotations, notes), sans filtre côté serveur. */
async function children(prefix, key, itemKey) {
  const out = [];
  for (let start = 0; start < 500; start += 100) {
    const r = await call(`${prefix}/items/${itemKey}/children?limit=100&start=${start}`, key);
    out.push(...r);
    if (r.length < 100) break;
  }
  return out;
}

/** Charge un document : ses PDF et toutes les annotations qu'on y a faites. */
export async function loadReading(prefix, key, item) {
  let atts;
  if (item.itemType === 'attachment') atts = [{ key: item.key, pdf: true }];
  else {
    const ch = await children(prefix, key, item.key);
    atts = ch.filter((c) => c.data.itemType === 'attachment').map((c) => ({ key: c.data.key, pdf: c.data.contentType === 'application/pdf' }));
  }
  const annotations = [];
  for (const a of atts) {
    const ch = await children(prefix, key, a.key);
    annotations.push(...ch.filter((c) => c.data.itemType === 'annotation').map((c) => mapAnnotation(c.data)));
  }
  annotations.sort((a, b) => (a.page || '').localeCompare(b.page || '', undefined, { numeric: true }));
  const main = atts.find((a) => a.pdf) ?? atts[0];
  return { attachmentKey: main?.key ?? item.key, prefix, library: '', title: item.title, authors: item.authors, year: item.year, annotations, lastModified: '', hasPdf: atts.length > 0 };
}
