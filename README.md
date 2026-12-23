# Filigrane

Ajoutez un filigrane à vos documents (pièce d'identité, bulletins de salaire, avis d'imposition…) **sans rien envoyer sur Internet**.

Équivalent local de [FiligraneFacile](https://filigrane.beta.gouv.fr/) (service de l'État, dont le code source est dans [Dossier-Facile-Frontend](https://github.com/MTES-MCT/Dossier-Facile-Frontend)) : là où le service officiel envoie vos fichiers sur ses serveurs, cette version fait tout le traitement dans votre navigateur. Projet indépendant, sans affiliation.

## Utilisation

Ouvrez [https://loorisr.github.io/filigrane/](https://loorisr.github.io/filigrane/) dans un navigateur récent. Le traitement se fait dans le navigateur : vos fichiers ne sont envoyés nulle part. Les bibliothèques nécessaires sont incluses dans `vendor/`.

Pour l'utiliser en local, servez le dossier avec un serveur statique (par exemple `python3 -m http.server` dans le dossier du projet, puis ouvrez `http://localhost:8000`) : les modules JavaScript ne se chargent pas depuis `file://`.

1. Sélectionnez, glissez ou collez vos fichiers : **jpg, png, heic, pdf** (et autres images lisibles par le navigateur). Vous pouvez les réordonner ou les retirer.
2. Saisissez le filigrane (100 caractères maximum, comme le service officiel). Des suggestions sont proposées et la date du jour peut être ajoutée automatiquement.
3. Cliquez sur **Ajouter le filigrane**, vérifiez l'aperçu, puis **Télécharger le document filigrané**.

Options avancées :

- un PDF distinct par fichier, ou un seul PDF regroupant tout (par défaut) ;
- couleurs variées ou filigrane gris uniforme ;
- ne pas recouvrir les QR codes et les 2D-Doc (DataMatrix), pour qu’ils restent lisibles. Le lecteur embarqué reconnaît aussi les codes Aztec et PDF417, et plusieurs codes par page. Une page dont un code est trop petit pour rester lisible à la définition habituelle (1240 px de large) est produite en 1860 px ;
- mémoriser le texte et les options sur l’appareil (désactivé par défaut).

Les PDF protégés par mot de passe sont pris en charge : le mot de passe est demandé dans une boîte de dialogue à l'ouverture.

## Fonctionnement

Chaque page (image ou page de PDF) est rastérisée, mise au format A4, filigranée puis enregistrée en JPEG dans un PDF A4. Le résultat est donc **aplati** : le filigrane ne peut pas être supprimé en éditant le PDF. Les métadonnées d'origine (EXIF, GPS, métadonnées PDF) ne sont pas conservées.

Le filigrane reproduit l'implémentation Java de FiligraneFacile (`BOPdfDocumentTemplate`) : texte répété sur dix lignes inclinées à -25°, superposé à une copie floutée, avec une opacité, un interligne et un rayon de flou tirés au hasard (le résultat diffère donc légèrement à chaque génération). Les tailles suivent les arrondis entiers du code Java, et le rayon du noyau gaussien Java est converti en écart-type pour le flou du navigateur. L'option couleur reprend les couleurs RGBA du code Java ; la distorsion n'est pas implémentée.

Différences restantes : le rendu des polices diffère entre le canvas du navigateur et Java AWT, et le lecteur Java détecte plus de formats de codes-barres linéaires que le lecteur inclus ici.

## Bibliothèques incluses (`vendor/`)

- [pdf.js](https://github.com/mozilla/pdf.js) 6.5.438 (`pdf.min.mjs`, `pdf.worker.min.mjs`, et les dossiers `wasm/`, `standard_fonts/`, `cmaps/`, `iccs/`), Apache-2.0 : lecture des PDF, y compris les images JBIG2, JPEG 2000 et CCITT des documents scannés
- [jsPDF](https://github.com/parallax/jsPDF) 4.2.1, MIT : création du PDF
- [zxing-wasm](https://github.com/Sec-ant/zxing-wasm) 3.1.9, MIT (contient [zxing-cpp](https://github.com/zxing-cpp/zxing-cpp), Apache-2.0) : détection des QR codes, DataMatrix (2D-Doc), Aztec et PDF417, plusieurs codes par page
- [jsQR](https://github.com/cozmo/jsQR), Apache-2.0 : détection de secours des QR codes si zxing-wasm ne peut pas se charger
- [heic-to](https://github.com/hoppergee/heic-to) 1.6.7, LGPL-3.0, version `csp` : conversion HEIC avec [libheif](https://github.com/strukturag/libheif) 1.23.7, chargé uniquement si le navigateur ne lit pas le HEIC nativement

La page définit une Content-Security-Policy qui limite le chargement aux ressources locales (`'self'`) et aux données générées dans le navigateur (`blob:`, `data:`). L'évaluation de code JavaScript (`'unsafe-eval'`) et les connexions réseau vers un autre domaine ne sont pas autorisées.

## Développement

Le site n'a pas d'étape de compilation : `index.html`, `style.css`, `app.js` et `vendor/` sont servis tels quels. Node.js ne sert qu'aux tests et à la mise à jour des bibliothèques.

```sh
npm ci                            # outils de développement
npx playwright install chromium   # navigateur utilisé par les tests
npm test                          # tests Playwright
npm run vendor:check              # vérifie que vendor/ correspond à package.json
```

Pour mettre à jour une bibliothèque : changez sa version (`npm install --save-dev --save-exact pdfjs-dist@x.y.z`), lancez `npm run vendor`, puis `npm test`, et reportez la version ci-dessus. Ne modifiez pas `vendor/` à la main.

## Licence

Le code du projet est sous licence [MIT](LICENSE). Les bibliothèques de `vendor/` gardent leur propre licence, fournie à côté de chacune ou dans `vendor/licenses/`.
