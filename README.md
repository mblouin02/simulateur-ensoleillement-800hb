# Simulateur d’ensoleillement — 800, boul. Henri-Bourassa Ouest

Outil web 3D (FR/EN, mobile) pour visualiser l’ombre portée du projet immobilier du
800, boul. Henri-Bourassa Ouest (Montréal) sur les maisons voisines des rues Meilleur,
Hogue et de la place Fleury — à toute heure et toute date.

## Fonctions
- Vue 3D navigable comme Google Maps (glisser, Ctrl/clic droit pour pivoter/incliner, molette, pincer, clavier).
- Soleil, lune (phase exacte) et ciel étoilé; ambiance lever/coucher de soleil; fenêtres éclairées la nuit.
- Lecture animée de la journée, choix de la date, « Maintenant ».
- Analyse d’un point (sol, mur, toit, fenêtre) : durée d’ombre, début/fin, ombre ajoutée par le projet,
  tableau de 15 dates (1er de chaque mois, solstices, jour choisi), graphique annuel.
- Sol en imagerie satellite avec le plan du projet drapé sur le terrain; zone d’arbres conservés (bandes de 10 m et 17 m) laissée en imagerie réelle.
- Bouton « Afficher / Masquer les bâtiments » (mode plan à plat, ombres conservées); projet proposé activable dans les couches.
- **Vue de la cuisine** : on choisit une adresse et la caméra se place à la fenêtre arrière de la maison.
- Lien de partage qui conserve la date, l’heure, la vue et le point choisi.

## Données
| Élément | Source |
|---|---|
| Implantation et hauteurs du projet | Plan d’implantation phase 2, Atelier Chaloub — présentation de consultation publique du 26 juin 2025 (diapo 21) |
| Empreintes des bâtiments, arbres, rues | © contributeurs OpenStreetMap (ODbL) |
| Nombre d’étages, adresses, limites de lots | Ville de Montréal — Unités d’évaluation foncière (CC BY 4.0) |
| Imagerie satellite (optionnelle) | Esri World Imagery |

Le plan est géoréférencé par trois coins du lot (limites cadastrales inchangées côté rue Meilleur
et place Fleury); erreur résiduelle < 0,7 m, échelle 3,79 px/m (barre d’échelle : 3,77 px/m).

### Hypothèses
- Volumes du projet = enveloppe maximale du plan, hauteurs « HAUTEUR » (12 m à 42 m), sans retraits.
- Maisons du côté sud de la rue Meilleur : empreintes OSM déplacées vers le nord (0 à 2,4 m, médiane ~1 m) pour aligner la façade arrière sur le bord des toits de l’imagerie Esri (les maisons du 10510 au 10640, même modèle, sont orientées comme le 10610 et leurs façades avant et arrière placées exactement sur celles du 10610) (`tools/align_meilleur.py` → `tools/src/meilleur_align.json`, appliqué par `prep.py`).
- Maisons : 1 étage ≈ 5,2 m, 2 étages ≈ 8,1 m, 3 étages ≈ 10,7 m (rez-de-chaussée surélevé ~1 m).
- Terrain plat. Arbres : hauteur 8–14 m, feuillage de mai à octobre (optionnel dans le calcul).
- Rangée d’arbres entre la rue Meilleur et le projet : 101 couronnes détectées sur l’imagerie Esri (`tools/treeline.py` → `tools/src/treeline.json`, modifiable à la main), hauteur estimée d’après le diamètre de la couronne (8 à 18 m); feuillus selon les saisons, conifères verts toute l’année; activable dans les couches.
- Clôtures à piquets de 1,5 m (5 pi), 50 % ajourées (piquets et espaces de 9 cm, testés un à un dans le calcul), autour des cours arrière des 30 lots qui touchent le terrain du projet (ou n’en sont séparés que par la bande de ~3 m derrière la rue Meilleur) (ligne arrière + côtés jusqu’à la maison), générées à partir des limites de lots; comptées comme ombre existante (désactivables dans les couches).
- Une surface tournée à l’opposé du soleil compte comme ombragée.

## Développement
Site 100 % statique (three.js via CDN, aucun build).

```bash
python -m http.server 8000      # puis http://localhost:8000
python tools/prep.py            # régénère data/site.json et assets/plan_lot.webp depuis tools/src/
```

Structure : `js/astro.js` (éphémérides, fuseau horaire), `js/shade.js` (calcul d’ombre exact par
lancer de rayons sur prismes), `js/world.js` (scène 3D), `js/controls.js` (navigation),
`js/main.js` (interface), `js/i18n.js` (FR/EN).

*Simulation indicative et non officielle.*
