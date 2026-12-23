# Revue de code : bugs, améliorations et suivi des corrections

Revue de `app.js`, `index.html`, `style.css` et des bibliothèques de `vendor/` (commit `463923b`).
Les points sont classés par importance. Les numéros de ligne renvoient à `app.js`, sauf mention contraire.

## État des corrections (12 décembre 2026)

Les corrections décrites ci-dessous ont été appliquées dans `app.js`, `index.html`, `style.css`, `README.md` et `vendor/`. Elles ont été vérifiées dans Chromium avec des images JPG, HEIC, 48 Mpx et très hautes, des PDF A4, Letter, protégés par mot de passe, JBIG2, JPEG 2000 et CCITT, des QR codes et des DataMatrix, ainsi que les replis jsQR et flou.

- **Sections 1 et 2 :** tous les bugs sont corrigés.
- **Section 3.1 :** tous les points sont traités.
- **Sections 3.2 et 3.3 :** traités partiellement (voir le détail).
- **Section 3.4 :** traité le 23 décembre 2026 (voir ci-dessous).

Les numéros de ligne ci-dessous renvoient toujours au commit d'origine `463923b`.

### Deuxième revue (23 décembre 2026)

Corrigé, avec un test Playwright pour chaque point :

- la suggestion « Destinataire » pouvait être validée sans remplacer `[destinataire]` ;
- l'ancien PDF restait téléchargeable après une modification du texte, des fichiers ou des options. Il est maintenant retiré, et le formulaire est figé pendant le traitement ;
- les petits 2D-Doc (environ 15 mm) des photos et des scans n'étaient pas détectés à 1240 px. La détection se fait aussi à 1860 px, et la page est produite à cette définition si cela révèle un code de plus. Coût mesuré : environ 0,17 s par page ;
- `.container` annulait les marges verticales de `main` ;
- le focus clavier était perdu en déplaçant ou en retirant un fichier.

Maintenance : licence MIT, licences des bibliothèques, tests et intégration continue, script `npm run vendor`, remplacement de heic2any par heic-to (sans `'unsafe-eval'`), suppression de QuickJS.

Reste à faire :

- réduire le poids des PDF (choix « léger / haute qualité ») ;
- produire les pages en paysage sur une page A4 paysage ;
- ajouter un bouton « Annuler » pendant le traitement ;
- nommer chaque bouton en mode « PDF distinct », et ajouter « Tout télécharger » ;
- accepter le collage d'une image quand le curseur est dans le champ de texte ;
- tester dans Firefox et Safari (les tests n'utilisent que Chromium).

### Vérification des corrections (commit `5aad4ea`)

Le commit des corrections a été relu. Deux régressions ont été trouvées, et quelques points ont été rendus plus robustes. Tout est corrigé dans le commit suivant.

- **🐞 Le bouton « Annuler » du dialogue de mot de passe bloquait le traitement.** `openPdf()` appelait `update(null)`. pdf.js 6.5 transmet alors `null` comme mot de passe au worker, qui redemande aussitôt le mot de passe : le dialogue se rouvrait sans fin et le traitement ne se terminait jamais. On appelle maintenant `update(new Error(...))`, ce qui fait rejeter la tâche de chargement : le fichier est ignoré avec le message « PDF protégé par mot de passe ».
- **🐞 La touche Entrée annulait au lieu de valider.** Dans un formulaire, Entrée déclenche le premier bouton de type submit. Ici c'était « Annuler », placé avant « Ouvrir » dans le HTML. Combiné au bug précédent, le dialogue se rouvrait sans tenir compte du mot de passe saisi. « Ouvrir » est désormais le premier dans le HTML ; `flex-direction: row-reverse` l'affiche toujours à droite.
- **Repli du flou :** la détection de `ctx.filter` vérifie maintenant que la valeur `blur(1px)` est bien conservée. Avant, elle testait seulement l'existence de la propriété, alors que certains moteurs l'exposent sans l'appliquer.
- **Suppression d'un fichier partiel :** si `deletePage()` échouait, le code recréait un document jsPDF vide. En mode « PDF unique », les pages des fichiers déjà traités étaient alors perdues sans aucun message. L'erreur interrompt désormais la génération avec un message.
- **`addPage()` :** si `addImage()` échoue après `pdf.addPage()`, la page blanche ajoutée est supprimée. Avant, elle restait dans le PDF sans être comptée dans `doc.pages`, ce qui faussait ensuite la suppression des pages partielles.

Testé dans Chromium headless avec un PDF chiffré généré par jsPDF : l'annulation ignore le fichier et conserve les autres ; un mauvais mot de passe validé avec Entrée affiche « Mot de passe incorrect » ; le bon mot de passe validé avec Entrée produit le PDF. Le mode « PDF distinct » a aussi été testé avec une image et un PDF. Les mêmes tests de mot de passe échouent sur `5aad4ea`.

Points vérifiés sans problème : le `PDFWorker` partagé n'est pas détruit par `loadingTask.destroy()`, car pdf.js ne détruit que les workers qu'il a créés. `page.render()` remplit tout le canvas en blanc avant d'appliquer `transform`. Les pages produites sont toujours bornées à 1240 × 1754 px. Enfin, `locateFile` de zxing-wasm évite bien l'URL jsDelivr par défaut, que la CSP bloquerait.

---

## 1. Bugs importants

### 1.1 Les images JPEG 2000, JBIG2 et CCITT des PDF ne sont pas décodées (pages scannées blanches)

**État : ✅ corrigé.** Les dossiers `wasm/`, `standard_fonts/`, `cmaps/` et `iccs/` de pdfjs-dist 6.5.438 ont été ajoutés à `vendor/pdfjs/`. `PDF_OPTIONS` passe `wasmUrl`, `standardFontDataUrl`, `cMapUrl`, `cMapPacked` et `iccUrl` en URLs absolues (nécessaire depuis le Web Worker). Vérifié avec des PDF JBIG2, JPEG 2000 et CCITT : les pages ne sont plus blanches.

**Où :** `openPdf()` (l. 172), `countPages()` (l. 217), `vendor/`.

Dans pdf.js 6.5, ces trois formats passent par des modules WebAssembly : `openjpeg.wasm` pour JPEG 2000, et `jbig2.wasm` pour JBIG2 et CCITT. pdf.js les télécharge depuis l'option `wasmUrl`, avec un repli JavaScript (`*_nowasm_fallback.js`) chargé depuis la même URL. Or :

- `getDocument()` est appelé sans `wasmUrl` (valeur par défaut : `null`) ;
- ni les `.wasm` ni les fichiers de repli ne sont dans `vendor/`.

Vérifié dans `pdf.worker.min.mjs` : `JpxImage` et `JBig2CCITTFaxImage` étendent `WasmImage`, et il n'y a plus de décodeur JBIG2 en pur JavaScript. Quand le module ne se charge pas, pdf.js affiche un avertissement dans la console et **le rendu continue sans l'image**.

**Conséquence :** un PDF scanné (relevé bancaire, avis scanné en noir et blanc, fax, etc.) utilise souvent JBIG2 ou CCITT G4. Ses pages sortent blanches, mais avec le filigrane, et **aucune erreur n'est affichée**. L'utilisateur peut envoyer un document vide sans s'en rendre compte.

Même cause, effets moins graves :
- sans `iccUrl` ni `wasmUrl`, pas de gestion des profils ICC (avertissement « No ICC color space support ») : les couleurs peuvent être légèrement fausses ;
- sans `standardFontDataUrl`, les polices standard non incorporées sont remplacées par des polices système ;
- sans `cMapUrl`, le texte CJK qui utilise des CMaps non incorporées peut manquer.

**Correctif :** copier dans `vendor/pdfjs/` les dossiers `wasm/`, `standard_fonts/`, `cmaps/` et `iccs/` de la distribution `pdfjs-dist` 6.5.438, puis :

```js
const PDF_OPTIONS = {
  wasmUrl: 'vendor/pdfjs/wasm/',
  standardFontDataUrl: 'vendor/pdfjs/standard_fonts/',
  cMapUrl: 'vendor/pdfjs/cmaps/',
  cMapPacked: true,
  iccUrl: 'vendor/pdfjs/iccs/',
};
pdfjsLib.getDocument({ data, ...PDF_OPTIONS });
```

À tester avec un PDF contenant une image JBIG2 et un autre avec du JPEG 2000. Mettre à jour la liste des bibliothèques dans le README.

### 1.2 Les « 2D-Doc » ne sont pas protégés : ce sont des DataMatrix, pas des QR codes

**État : ✅ corrigé.** zxing-wasm 3.1.9 est vendé dans `vendor/zxing-wasm/` et détecte QR, DataMatrix, Aztec et PDF417, avec plusieurs codes par page. Le repli jsQR a été corrigé. Les zones détectées couvrant plus de 50 % de la page sont ignorées. Le libellé et le README ne parlent plus de « QR codes » seuls.

**Où :** `qrBox()` (l. 240-251), libellé `index.html` l. 55.

Le 2D-Doc de l'ANTS (avis d'imposition, justificatifs de domicile, bulletins de salaire, etc.) est un code **DataMatrix**. `jsQR` ne lit que les QR codes. L'option « Ne pas recouvrir les QR codes (2D-Doc, etc.) » ne protège donc pas le 2D-Doc, qui est justement le cas d'usage cité. Le filigrane recouvre le code, qui peut alors devenir illisible pour le destinataire qui veut vérifier le document.

Autres limites :
- `jsQR` ne renvoie qu'**un seul** code par page ;
- un faux positif aberrant (un très grand rectangle) effacerait une grande partie du filigrane : aucune taille maximale n'est vérifiée.

**Correctif :**
- utiliser [`zxing-wasm`](https://github.com/Sec-ant/zxing-wasm) (zxing-cpp, à vendorer) : il lit les QR codes, les DataMatrix, l'Aztec et le PDF417, et plusieurs codes par image, comme le ZXing Java du service officiel ;
- en solution plus légère : `BarcodeDetector` avec les formats `['qr_code', 'data_matrix']` quand le navigateur le propose (Chrome sur Android, macOS et ChromeOS ; pas sur Windows ni Linux), et `jsQR` sinon ;
- ignorer les zones qui dépassent par exemple 15 % de la surface de la page ;
- en attendant, corriger le libellé et le README pour ne pas promettre une protection du 2D-Doc.

### 1.3 Avec un texte court ou en minuscules, le filigrane ne couvre pas le coin supérieur droit

**État : ✅ corrigé.** Le nombre de répétitions est calculé avec `measureText()` et la diagonale (`Math.ceil(diagonal / unit) + 1`). Vérifié avec « Copie » et « illisible fil » : le coin supérieur droit est couvert.

**Où :** `applyWatermark()` (l. 257).

La ligne répète le texte jusqu'à environ 128 caractères (`1 + floor(128 / text.length)` fois), sans regarder sa largeur réelle en pixels. Mesures avec Liberation Sans 28 px (mêmes métriques qu'Arial), sur une page de 1240 × 1754 px (diagonale de 2148 px) inclinée à -25° :

| Texte saisi | Largeur de la ligne | Bande non couverte au bord droit (pire ligne) |
|---|---|---|
| `Copie` | 1641 px | **≈ 356 px** |
| `Document exclusivement destiné à la location immobilière — 12/12/2026` | 1852 px | ≈ 144 px |
| `COPIE CONFORME` | 2253 px | 0 px |
| `illisible fil` | 1204 px | **≈ 793 px** |

Avec un texte en minuscules (le cas le plus courant), une zone en haut à droite de la page n'a donc pas de filigrane. On peut y découper ou y recopier un élément du document. Le code Java a peut-être le même défaut, mais rien n'oblige à le reproduire.

**Correctif :** calculer le nombre de répétitions à partir de la largeur mesurée :

```js
ctx.font = ...; // avant de construire la ligne
const unit = ctx.measureText(text).width;
const watermark = text.repeat(Math.max(1 + Math.floor(128 / text.length), Math.ceil(diagonal / unit) + 1));
```

### 1.4 Les photos de smartphone peuvent échouer sur iOS (limite de surface des canvas)

**État : ✅ corrigé.** L'image est dessinée directement dans le canvas A4 final depuis l'élément `<img>`, sans canvas intermédiaire à sa taille d'origine. La page est bornée à 1240 × 1754 px et `getContext('2d')` est vérifié. Testé avec une image de 48 Mpx et une image de 1300 × 20 000 px.

**Où :** `imagePages()` (l. 162-168), `fitImageToPage()` (l. 223-238), `applyWatermark()` (l. 254-255).

- `imagePages()` copie l'image dans un canvas **à sa taille d'origine**. Une photo de 24 Mpx (format par défaut des iPhone récents) ou de 48 Mpx dépasse la limite de surface d'un canvas dans Safari iOS (historiquement environ 16,7 Mpx). Selon la version, Safari lève une erreur ou dessine un canvas vide : on obtient une page blanche filigranée.
- Les images très hautes et étroites (capture d'écran défilante, ticket de caisse) sont un autre cas. Au-delà de 1240 px de large, `fitImageToPage()` réduit avec `MAX_PAGE_WIDTH / source.width` et non `MAX_PAGE_WIDTH / width`. Le canvas A4 qui en résulte peut alors être énorme : une image de 1300 × 20 000 px donne une page d'environ 13 500 × 19 000 px, puis trois canvas carrés d'environ 23 000 px de côté dans `applyWatermark()`. Cela dépasse aussi les limites de Chrome et de Firefox.

**Correctif :**
- ne pas créer le canvas intermédiaire : `drawImage` accepte directement l'`ImageBitmap`. On peut aussi réduire l'image dès le décodage avec `createImageBitmap(file, { resizeWidth, resizeHeight, resizeQuality: 'high' })` ;
- borner la taille de la page produite (par exemple `scale = MAX_PAGE_WIDTH / width` dans tous les cas, ou une surface maximale), même si cela s'écarte du code Java pour ces cas extrêmes ;
- vérifier que `getContext('2d')` ne renvoie pas `null` et afficher une erreur claire au lieu d'une page blanche.

---

## 2. Bugs mineurs

### 2.1 Chaque page de PDF est légèrement floutée par un rééchantillonnage sous-pixel

**État : ✅ corrigé.** La page PDF est rendue directement dans le canvas A4 final via `page.render({ transform })`, avec des décalages et des tailles arrondis. Testé sur des PDF A4 et Letter.

**Où :** `pdfPages()` (l. 200-202) puis `fitImageToPage()` (l. 231-236).

La page est rendue à environ 1240 px, puis recopiée dans le canvas A4 avec une échelle et un décalage non entiers. Simulation :

| Format de page (pt) | Rendu | Échelle appliquée ensuite | Décalage |
|---|---|---|---|
| 595 × 842 (A4 arrondi, très fréquent) | 1239 × 1753 | 1,00041 | 0,25 px |
| 595,28 × 841,89 | 1240 × 1753 | 1 | 0,36 px vertical |
| 612 × 792 (Letter) | 1240 × 1604 | 1 | 74,86 px vertical |

Un décalage fractionnaire suffit pour que le navigateur interpole toute la page : le texte fin du document s'adoucit, puis il est encore compressé en JPEG.

**Correctif :** arrondir le décalage et la taille dans `fitImageToPage()` (et dessiner à l'échelle 1 quand l'écart est inférieur à un pixel). Mieux : rendre la page PDF directement dans le canvas A4 final, avec le paramètre `transform` de `page.render()`, ce qui supprime une copie.

### 2.2 La progression est fausse pour les PDF protégés par mot de passe

**État : ✅ corrigé.** Le pré-comptage des pages est supprimé : on part d'une estimation d'une page par fichier, puis `progress.max` est corrigé à la première page (`total - 1`). En cas d'échec en cours de fichier, la barre avance des pages restantes. Vérifié avec un PDF protégé de 5 pages (progression « page n sur 5 »).

**Où :** `countPages()` (l. 214-221) et la boucle de la l. 372.

`countPages()` compte 1 page pour un PDF protégé. Pour un tel PDF de 5 pages, on voit donc « page 4 sur 2 », et la barre reste pleine. Or `pdfPages()` renvoie le vrai `total`, que la boucle ignore (`{ canvas: page }`).

**Correctif :** à la première page de chaque fichier, corriger `progress.max += total - estimation`. Si un fichier échoue en cours de route, avancer la barre des pages restantes pour qu'elle atteigne la fin.

### 2.3 Chaque PDF est ouvert deux fois et tous sont chargés en même temps

**État : ✅ corrigé.** Les PDF sont lus séquentiellement ; `countPages()` et le `Promise.all()` ont été supprimés. Un seul `PDFWorker` est partagé entre les documents.

**Où :** l. 362 (`Promise.all(files.map(countPages))`).

Tous les fichiers sont lus en mémoire **en parallèle** (jusqu'à 50 Mo chacun), puis chaque PDF est relu et réanalysé par `pdfPages()`. Chaque `getDocument()` démarre aussi son propre worker.

**Correctif :** compter les pages fichier par fichier, ou se contenter de la correction du 2.2 (estimer 1 page par fichier, puis corriger). Partager un seul worker avec `new pdfjsLib.PDFWorker()` passé en option `worker`.

### 2.4 Fuite du worker pdf.js quand un PDF est illisible

**État : ✅ corrigé.** `task.destroy()` est appelé dans le `catch` de `openPdf()`.

**Où :** `openPdf()` (l. 181-187).

Si `task.promise` échoue pour une autre raison qu'une annulation, `task.destroy()` n'est jamais appelé : le worker reste actif. Ajouter `task.destroy()` dans le `catch`.

### 2.5 Un fichier en erreur en cours de route laisse un PDF incomplet

**État : ✅ corrigé.** En cas d'échec en cours de fichier, les pages partielles sont supprimées du PDF (`deletePage`), les aperçus de ce fichier sont retirés et le message indique le nombre de pages traitées. Le document jsPDF est recréé si toutes ses pages ont été supprimées.

**Où :** l. 371-388.

Si la page 3 d'un PDF de 5 pages échoue, les pages 1 et 2 restent dans le document. En mode « PDF unique », le résultat mélange des fichiers complets et un fichier tronqué. Une erreur s'affiche, mais le bouton de téléchargement est présenté comme si tout s'était bien passé.

**Correctif :** préciser dans le message le nombre de pages traitées (« 2 pages sur 5 »), ou écarter le fichier partiel (garder sa position de départ et supprimer ses pages avec `pdf.deletePage`).

### 2.6 Le flou du canvas n'est pas pris en charge partout (à vérifier)

**État : ✅ corrigé.** Le support de `ctx.filter` est testé au chargement ; sinon un flou de repli par réduction/agrandissement est utilisé. Testé en supprimant `CanvasRenderingContext2D.prototype.filter`.

**Où :** l. 277 (`blurCtx.filter = 'blur(...)'`).

`CanvasRenderingContext2D.filter` n'est arrivé que tardivement dans Safari. Là où il manque, la propriété est ignorée sans erreur : la copie « floutée » est une deuxième couche nette, d'opacité 0,75 à 0,95, et le filigrane devient bien plus opaque et différent du modèle.

**Correctif :** tester le support (`ctx.filter = 'blur(1px)'; ctx.filter === 'blur(1px)'`) et, sinon, faire un flou de repli (réduire puis agrandir le canvas, ou un petit box blur en trois passes).

### 2.7 Divers

**État : ✅ corrigé.**
- `'use strict'` inutile supprimé.
- Compteur initialisé au chargement, sur `pageshow`, et suffixé par « + date du jour ».
- Le texte d'aide précise que les autres formats dépendent du navigateur.
- `dragleave` stabilisé avec un compteur `dragenter`/`dragleave`.
- Noms de fichiers dédupliqués en PDF distinct (`-2`, `-3`, etc.).
- Le compteur indique « + date du jour » quand l'option est active.

- **l. 3 :** `'use strict';` placé après un `import` n'est pas une directive, et un module est de toute façon en mode strict. À supprimer.
- **l. 115-116 :** le compteur n'est pas mis à jour au chargement. Si le navigateur restaure la valeur du champ (retour arrière, bfcache), il affiche « 0/100 ». Appeler `updateCounter()` au démarrage, et sur `pageshow`.
- **l. 54 :** `tiff?` et `image/svg+xml` sont acceptés mais `createImageBitmap` ne les décode pas (sauf le TIFF dans Safari). L'utilisateur ne l'apprend qu'au traitement. Soit les retirer, soit dire « peut ne pas être pris en charge ».
- **l. 107-108 :** `dragleave` se déclenche en passant sur les éléments enfants de la zone de dépôt, ce qui fait clignoter la classe `drag`. Utiliser un compteur `dragenter`/`dragleave` ou `e.relatedTarget`.
- **l. 388 :** en mode « PDF distinct », deux fichiers de même nom de base (`scan.pdf` et `scan.jpg`) donnent le même nom de téléchargement. Ajouter un suffixe (`-2`).
- **l. 127 :** avec la date, le texte peut dépasser les 100 caractères affichés par le compteur. C'est cohérent avec le service officiel, mais le compteur pourrait l'indiquer (« + date »).

---

## 3. Améliorations

### 3.1 Confidentialité et sécurité

**État : ✅ corrigé.**
- CSP ajoutée et testée avec pdf.js, zxing-wasm, les aperçus `blob:` et heic2any. `'unsafe-eval'` a dû être ajouté pour heic2any ; `connect-src 'self'` empêche toujours tout envoi vers un autre domaine.
- `prompt()` remplacé par un `<dialog>` avec `<input type="password">`, y compris pour un mot de passe incorrect.
- Badge remplacé par « 100 % local » (pas de service worker ajouté).
- Suppression des métadonnées (EXIF, GPS, PDF) indiquée dans l'interface et le README.

- **Ajouter une Content-Security-Policy** dans `index.html`. Elle garantit techniquement qu'aucun fichier ne peut partir sur le réseau, ce qui est le principal argument du projet :
  ```html
  <meta http-equiv="Content-Security-Policy"
        content="default-src 'self'; connect-src 'self'; img-src 'self' blob: data:; worker-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">
  ```
  À tester avec heic2any (il peut créer des workers `blob:` ou avoir besoin de `'unsafe-eval'`), avec les modules wasm de pdf.js (1.1) et avec l'aperçu « Ouvrir » (`blob:`).
- **Mot de passe des PDF :** `prompt()` affiche le mot de passe en clair et bloque la page. Le remplacer par un `<dialog>` contenant un `<input type="password">`.
- **Badge « 100 % hors ligne » :** la page ne fonctionne pas sans réseau, faute de service worker. Soit ajouter un service worker (PWA installable, ce qui renforce l'argument), soit écrire « 100 % local ».
- Indiquer dans l'interface ou le README que les **métadonnées sont supprimées** (EXIF, GPS des photos, métadonnées des PDF d'origine), puisque tout est réencodé. C'est un vrai avantage, et il n'est pas mis en avant.

### 3.2 Performance et mémoire

**État : partiellement corrigé.**
- ✅ `toDataURL()` remplacé par `toBlob()` + `Uint8Array`, et la taille du PDF produit est affichée.
- ❌ `OffscreenCanvas` non ajouté.
- ❌ La qualité JPEG adaptative / les niveaux de gris ne sont pas implémentés.

- **l. 322 :** `toDataURL('image/jpeg', .9)` produit une chaîne base64 (+33 %) de façon synchrone. Utiliser `canvas.toBlob()`, puis passer `new Uint8Array(await blob.arrayBuffer())` à `addImage`. C'est asynchrone et cela fait moins de copies.
- Envisager `OffscreenCanvas` dans un Worker pour le filigrane et le flou, ce qui garderait l'interface fluide sur les longs documents.
- Pour les documents en noir et blanc, une qualité JPEG adaptée ou un rendu en niveaux de gris réduirait le poids du PDF. Les dossiers de location limitent souvent la taille des fichiers : afficher la taille du PDF produit à côté du bouton de téléchargement.

### 3.3 Ergonomie

**État : partiellement corrigé.**
- ✅ Bouton « Régénérer le filigrane ».
- ❌ Miniatures dans la liste non ajoutées.
- ❌ Réordonnancement par glisser-déposer non ajouté (boutons ↑/↓ conservés).
- ✅ Collage depuis le presse-papiers.
- ✅ Mémorisation optionnelle du texte et des options dans `localStorage`.
- ✅ `aria-live` déplacé sur une ligne de statut courte, sans relire toute la liste.

- Bouton **« Régénérer »** dans le résultat : l'aide dit qu'on peut régénérer, mais il faut remonter jusqu'au bouton principal.
- Afficher une **miniature** de chaque fichier dans la liste avant le traitement.
- Réordonner les fichiers par glisser-déposer, en plus des boutons ↑/↓.
- Permettre de **coller** une image depuis le presse-papier (`paste`), pratique pour les captures d'écran.
- Mémoriser les dernières options et le dernier texte dans `localStorage` (option à cocher, puisque c'est un outil de confidentialité).
- Annoncer aux lecteurs d'écran le nombre de fichiers plutôt que toute la liste : `aria-live` sur `#file-list` relit toute la liste à chaque modification.

### 3.4 Qualité du code et maintenance

**État : ✅ corrigé.**
- Tests Playwright dans `tests/`, lancés par GitHub Actions.
- `package.json` et `scripts/vendor.mjs` copient `node_modules` → `vendor/` ; `npm run vendor:check` vérifie la correspondance.
- `heic2any` remplacé par `heic-to` 1.6.7 ; `'unsafe-eval'` est retiré de la CSP.

- Pas de tests. Un test Playwright minimal (une image, un PDF A4, un PDF Letter, un PDF protégé, un PDF JBIG2) détecterait des régressions comme le 1.1 lors des mises à jour de pdf.js.
- Les versions des bibliothèques ne sont notées que dans le README. Ajouter un script (ou un `package.json` avec `devDependencies`) qui copie les fichiers de `node_modules` vers `vendor/`, avec les dossiers annexes de pdf.js, pour fiabiliser les mises à jour.
- `heic2any` 0.0.4 n'est plus maintenu (libheif ancienne, 1,3 Mo). [`libheif-js`](https://github.com/catdad-experiments/libheif-js) ou `heic-to` sont des alternatives plus récentes.

---

## Priorités suggérées

**État : ✅ les priorités 1 à 6 sont traitées.**

1. **1.1** : vendorer les fichiers wasm, polices, CMaps et ICC de pdf.js. Bug silencieux qui produit des pages blanches.
2. **1.3** : couvrir toute la page avec le filigrane. Correctif d'une ligne.
3. **1.2** : détecter les DataMatrix, ou au minimum corriger le libellé.
4. **1.4** : réduire les images au décodage et borner la taille des canvas.
5. **2.1, 2.2** : netteté des pages PDF et progression.
6. **3.1** : CSP et dialogue de mot de passe.
