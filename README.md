# Lecture critique

Compagnon de lecture pour **Zotero** : il te questionne pendant ta revue de littérature, **sans lire ni décider à ta place**.

> 🧪 Prototype 0.1. Pensé pour l'iPad (Zotero à gauche en Split View, cet outil à droite), mais il fonctionne dans n'importe quel navigateur.

## Principes
1. **Toi d'abord.** Le challenge ne s'ouvre qu'après que tu as pris position (oui / peut-être / non) et écrit ta raison.
2. **Des questions, jamais de verdict.** Chaque question dit *pourquoi* elle est posée. Tu n'as pas à te justifier auprès de l'outil.
3. **Aucun résumé automatique.** Rien n'est généré à ta place.
4. **Privé.** Aucune IA en ligne, aucun service tiers. La page n'est autorisée par le navigateur qu'à parler à `api.zotero.org` (voir la balise `Content-Security-Policy` de `index.html`).
5. **Lecture seule.** L'outil n'écrit jamais dans Zotero.

## Ce que fait la version 0.1
- **Lire → Mes textes** : tu choisis la **collection Zotero de ton projet** (bibliothèque personnelle ou groupe), puis un texte. L'outil charge ses surlignages et commentaires (synchronisés depuis l'iPad). L'onglet « Récemment annotés » liste les PDF où tu as annoté récemment.
- Te laisse classer chaque surlignage : **intrigant** (ça m'attire), **pertinent** (ça répond à ma question), ou les deux.
- Montre à quel critère de **ta** grille un surlignage ressemble (indice par mots communs, qui peut se tromper).
- Optionnel : repère des **passages non surlignés** qui ressemblent à tes critères, si Zotero a indexé le texte intégral du PDF.
- **Challenge-moi** : questions fondées sur ta raison, tes critères, tes surlignages et tes classements, plus deux questions constantes (meilleur argument inverse ; ce qui te ferait changer d'avis).
- **Journal** local : ta décision, ta raison, les questions posées, « maintenu » ou « changé d'avis », exportable en JSON.

## Démarrer
1. Crée une clé sur <https://www.zotero.org/settings/keys/new> : **uniquement** l'accès en lecture à ta bibliothèque personnelle.
2. Ouvre la page (voir « Héberger »), puis **Réglages → colle la clé → Se connecter**.
3. **Mes critères** : écris ta question de recherche et tes critères d'inclusion/exclusion.
4. **Lire** : choisis la collection de ton projet, puis un texte. Lis et surligne dans l'app Zotero ; reviens ici après la synchronisation pour décider et te faire challenger.

Sur iPad : Safari → Partager → **Sur l'écran d'accueil** pour l'installer comme une app.

## Héberger (au choix)
- **Essai local** : `npm start`, puis <http://localhost:8080>.
- **GitHub Pages** : Settings → Pages → branche choisie, dossier `/`. Attention : un dépôt **privé** exige un plan GitHub qui permet Pages privé ; sinon l'adresse est publique. Le code ne contient aucune donnée (la clé et le journal restent sur ton appareil).

## Limites connues
- Le lien entre le surlignage et les critères est **lexical** (mots communs), pas sémantique : il rate les synonymes.
- Seules les 100 dernières annotations de chaque bibliothèque (personnelle et groupes accessibles avec ta clé) sont lues.
- Le texte intégral n'existe que si Zotero l'a indexé ; sinon la section 3 le dit.
- Pas encore testé sur un vrai iPad : dis-moi ce qui coince.

## Développement
Aucune dépendance ni compilation : `src/logic.js` (règles, testées), `src/zotero.js` (API en lecture), `src/app.js` (interface). `npm test` lance les tests de la logique.

## Pistes suivantes
- Petit modèle de langage **local** (WebGPU) pour des questions plus fines, sans quitter l'iPad.
- Intégration à l'étape « texte intégral » de Biblikube.
