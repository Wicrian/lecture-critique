import test from 'node:test';
import assert from 'node:assert/strict';
import { stems, overlap, matchCriteria, buildChallenge, unhighlightedCandidates, journalStats } from '../src/logic.js';

const crit = [
  { id: '1', kind: 'inclusion', text: 'étudie la compréhension de lecture chez les adolescents' },
  { id: '2', kind: 'exclusion', text: 'population adulte en milieu professionnel' },
];

test('stems ignore accents, mots vides et casse', () => {
  assert.deepEqual([...stems('La Compréhension des ADOLESCENTS')], ['compre', 'adoles']);
});

test('overlap rapproche des formes proches', () => {
  assert.ok(overlap('Les adolescents et leur compréhension', crit[0].text).score >= 0.5);
  assert.equal(overlap('Traitement du signal radar', crit[0].text).score, 0);
});

test('matchCriteria trie par score et respecte le seuil', () => {
  const m = matchCriteria('Une étude de la compréhension chez les adolescents', crit);
  assert.equal(m.length, 1);
  assert.equal(m[0].criterion.id, '1');
});

test('le challenge refuse de s’ouvrir sans position ni raison', () => {
  assert.equal(buildChallenge({ decision: '', reason: 'x', criteria: crit }), null);
  assert.equal(buildChallenge({ decision: 'oui', reason: '   ', criteria: crit }), null);
});

test('le challenge ne rend jamais de verdict : que des questions', () => {
  const qs = buildChallenge({ decision: 'oui', reason: 'Je pense que oui.', criteria: crit, annotations: [] });
  assert.ok(qs.length >= 2);
  for (const x of qs) { assert.match(x.q, /\?$/); assert.ok(x.why.length > 0); }
});

test('critère d’inclusion absent de la raison et des surlignages → question', () => {
  const qs = buildChallenge({ decision: 'oui', reason: 'Article intéressant sur un sujet voisin, bien écrit et récent.', criteria: crit, annotations: [] });
  assert.ok(qs.some((x) => x.q.includes('critère d’inclusion')));
});

test('inclusion avec surlignage proche d’un critère d’exclusion → question', () => {
  const a = [{ key: 'a', text: 'échantillon : population adulte en milieu professionnel', comment: '' }];
  const qs = buildChallenge({ decision: 'oui', reason: 'Je retiens cet article car il traite de la compréhension chez les adolescents.', criteria: crit, annotations: a });
  assert.ok(qs.some((x) => x.q.includes('critère d’exclusion')));
});

test('plus d’intrigants que de pertinents → question sur la file « à explorer »', () => {
  const a = [{ key: 'a', text: 'x' }, { key: 'b', text: 'y' }, { key: 'c', text: 'z' }];
  const tags = { a: 'intrigant', b: 'intrigant', c: 'pertinent' };
  const qs = buildChallenge({ decision: 'oui', reason: 'La compréhension de lecture chez les adolescents est bien traitée ici.', criteria: crit, annotations: a, tags });
  assert.ok(qs.some((x) => x.q.includes('à explorer plus tard')));
});

test('passages non surlignés : exclut ceux déjà surlignés', () => {
  const t = 'Cette étude porte sur la compréhension de lecture chez les adolescents de secondaire. ' +
            'Un autre passage évoque la compréhension de lecture des adolescents en classe de français. ' +
            'Rien ne concerne ici les finances publiques dans cette phrase assez longue pour passer le filtre.';
  const ann = [{ text: 'Cette étude porte sur la compréhension de lecture chez les adolescents de secondaire.' }];
  const c = unhighlightedCandidates(t, ann, crit);
  assert.equal(c.length, 1);
  assert.match(c[0].text, /Un autre passage/);
});

test('journalStats', () => {
  const j = [{ after: { changed: true } }, { after: { changed: false } }, { after: null }];
  assert.deepEqual(journalStats(j), { challenged: 2, changed: 1, kept: 1, total: 3 });
});
