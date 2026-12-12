// Accès en LECTURE SEULE à l'API web de Zotero. Aucune écriture n'est faite.
const BASE = 'https://api.zotero.org';

async function call(path, key, { allow404 = false } = {}) {
  const res = await fetch(BASE + path, { headers: { 'Zotero-API-Key': key, 'Zotero-API-Version': '3' } });
  if (allow404 && res.status === 404) return null;
  if (res.status === 403 || res.status === 401) throw new Error('Clé Zotero refusée (vérifie qu’elle donne accès en lecture à ta bibliothèque).');
  if (res.status === 429) throw new Error('Zotero demande de ralentir : réessaie dans une minute.');
  if (!res.ok) throw new Error(`Zotero a répondu ${res.status}.`);
  return res.json();
}

export async function getUserId(key) {
  const k = await call(`/keys/${encodeURIComponent(key)}`, key);
  return k.userID;
}

/** Groupe les annotations les plus récentes par pièce jointe (PDF), la plus récente d'abord. */
export async function fetchRecentReadings(userId, key) {
  const anns = await call(`/users/${userId}/items?itemType=annotation&sort=dateModified&direction=desc&limit=100`, key);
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
  if (attKeys.length === 0) return [];
  const atts = await call(`/users/${userId}/items?itemKey=${attKeys.join(',')}`, key);
  const parentKeys = [...new Set(atts.map((a) => a.data.parentItem).filter(Boolean))];
  const parents = parentKeys.length ? await call(`/users/${userId}/items?itemKey=${parentKeys.join(',')}`, key) : [];
  const pById = new Map(parents.map((p) => [p.data.key, p.data]));
  return atts.map((att) => {
    const p = pById.get(att.data.parentItem);
    const creators = (p?.creators ?? []).slice(0, 2).map((c) => c.lastName || c.name).filter(Boolean).join(', ');
    return {
      attachmentKey: att.data.key,
      title: p?.title || att.data.title || att.data.filename || '(sans titre)',
      authors: creators, year: (p?.date ?? '').match(/\d{4}/)?.[0] ?? '',
      annotations: (byAtt.get(att.data.key) ?? []).sort((a, b) => (a.page || '').localeCompare(b.page || '', undefined, { numeric: true })),
      lastModified: byAtt.get(att.data.key)?.[0]?.modified ?? '',
    };
  }).sort((a, b) => b.lastModified.localeCompare(a.lastModified));
}

/** Texte intégral indexé par Zotero, s'il existe (sinon null). */
export async function fetchFulltext(userId, key, attachmentKey) {
  const r = await call(`/users/${userId}/items/${attachmentKey}/fulltext`, key, { allow404: true });
  return r?.content ?? null;
}
