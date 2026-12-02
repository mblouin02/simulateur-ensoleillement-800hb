// Tiny i18n: French (default for fr-* browsers) and English.
const STR = {
  fr: {
    title: 'Simulateur d’ensoleillement',
    subtitle: '800, boul. Henri-Bourassa O.',
    loading: 'Chargement du modèle 3D…',
    now: 'Maintenant',
    play: 'Lecture', pause: 'Pause',
    speed: 'Vitesse',
    sunrise: 'Lever', sunset: 'Coucher',
    with: 'Avec le projet', without: 'Sans le projet',
    showBuildings: 'Afficher les bâtiments', hideBuildings: 'Masquer les bâtiments', projectVisible: 'Projet proposé visible',
    treeZoneLabel: 'Zone d’arbres conservés', treeZoneToggle: 'Zone d’arbres conservés',
    layers: 'Couches', mode3d: 'Volumes 3D', modeFlat: 'Plan à plat',
    base: 'Fond de carte', baseMap: 'Carte', baseSat: 'Satellite',
    estFootprint: 'Empreinte estimée (absente d’OpenStreetMap)', sillPoint: 'bas de la fenêtre (2,13 m)', recent: 'Récentes', kitchenNearby: 'Près du projet',
    detailTrees: 'Arbres détaillés (d’après photos)',
    trees: 'Arbres', fences: 'Clôtures de cour', fenceType: 'Type de clôture', fenceWire: 'Grillage 5 pi', fencePicket: 'Piquets 5 pi', fenceWood: 'Bois plein 6 pi', treesCalc: 'Inclure arbres et clôtures dans le calcul d’ombre',
    planGround: 'Plan du projet au sol', labels: 'Numéros et étiquettes', flatShadows: 'Ombres en mode plan',
    sunPath: 'Trajectoire du soleil',
    zoomIn: 'Zoom avant', zoomOut: 'Zoom arrière', compass: 'Orienter vers le nord', tilt2d: 'Vue 2D', tilt3d: 'Vue 3D',
    kitchen: 'Vue de la cuisine', kitchenTitle: 'Vue de la cuisine', kitchenPick: 'Choisir une adresse',
    yardView: 'Vue de la cour', yardModeTitle: 'Mode vue de la cour arrière', yardModeDesc: 'Placez-vous au centre de la cour arrière d’une maison (yeux à 5 pi 8 po).', yardPoint: 'centre de la cour, au sol',
    vrTitle: 'Réalité virtuelle (360°)', vrDesc: 'Exporter ce point de vue pour un casque VR (Meta Quest, etc.).',
    vrImage: 'Exporter la vue actuelle en image VR', vrVideo: 'Exporter la journée et la vue en vidéo VR (1 h/s)',
    vrNoVideo: 'La vidéo VR demande Chrome ou Edge sur ordinateur.', vrCancel: 'Annuler',
    vrRenderingImg: 'Rendu de l’image 360°…', vrRenderingVid: 'Rendu de la vidéo 360°…', vrDone: 'Fichier enregistré dans vos téléchargements.',
    vrCancelled: 'Exportation annulée.', vrFailed: 'Échec de l’exportation',
    vrHelp: 'Pour la voir dans un Meta Quest : copiez le fichier dans le casque (câble USB ou application Meta Horizon) puis ouvrez-le dans Fichiers ou Galerie; il s’affiche en 360°.',
    kitchenModeTitle: 'Mode vue de la fenêtre de cuisine', kitchenModeDesc: 'Regardez le projet depuis la fenêtre arrière d’une maison.',
    kitchenSearch: 'Numéro ou rue…', kitchenHint: 'Glissez pour regarder autour',
    close: 'Fermer', exit: 'Quitter', floorGround: 'Rez-de-chaussée', floorUp: 'Étage', windowFrame: 'Cadre de fenêtre',
    hintTap: 'Touchez ou cliquez un point (cour, mur, toit, fenêtre) pour calculer son ensoleillement.',
    pointGround: 'Point au sol', pointWall: 'Point sur un mur', pointRoof: 'Point sur un toit', pointProject: 'Bâtiment du projet',
    shadeToday: 'Ombre ce jour', addedByProject: 'ajoutée par le projet', daylight: 'Durée du jour',
    shadeWith: 'Ombre avec projet', shadeWithout: 'Ombre sans projet', added: 'Ajout',
    start: 'Début', end: 'Fin', intervals: 'Périodes d’ombre', none: 'Aucune', allDay: 'Toute la journée',
    table: 'Tableau annuel', date: 'Date', annual: 'Ombre quotidienne sur l’année',
    month1: '1er', summerSol: 'Solstice d’été', winterSol: 'Solstice d’hiver', selectedDay: 'Jour choisi',
    share: 'Partager', copied: 'Lien copié dans le presse-papiers', clear: 'Effacer',
    openKitchen: 'Vue de la fenêtre', lit: 'Au soleil', shaded: 'À l’ombre', night: 'Nuit',
    storeys: 'ét.', storeysLong: 'étages', builtIn: 'construit en', height: 'hauteur',
    commercial: 'RDC commercial', social: 'logement social',
    help: 'Aide', helpTitle: 'Commandes',
    about: 'À propos', aboutTitle: 'À propos de ce simulateur',
    moon: 'Lune', sun: 'Soleil', alt: 'haut.', az: 'az.',
    legendLit: 'Soleil', legendExisting: 'Ombre existante', legendAdded: 'Ombre ajoutée par le projet',
    computing: 'Calcul…', h: 'h', min: 'min',
    skip: 'Passer',
    satAttrib: 'Imagerie © Esri, Maxar, Earthstar Geographics',
    lang: 'English',
    months: ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'],
    helpHtml: `
      <h3>Souris</h3>
      <ul><li><b>Glisser</b> : déplacer la carte</li>
      <li><b>Clic droit + glisser</b> ou <b>Ctrl + glisser</b> : pivoter et incliner</li>
      <li><b>Molette</b> : zoom (vers le curseur) · <b>double-clic</b> : zoom avant</li>
      <li><b>Clic</b> : analyser l’ensoleillement d’un point</li></ul>
      <h3>Clavier</h3>
      <ul><li><b>Flèches</b> : déplacer · <b>Maj + flèches</b> : pivoter / incliner</li>
      <li><b>+ / −</b> : zoom · <b>N</b> : nord en haut · <b>U</b> : vue 2D / 3D</li>
      <li><b>Espace</b> : lecture / pause · <b>[ / ]</b> : ±15 min · <b>Échap</b> : quitter la vue cuisine</li></ul>
      <h3>Tactile</h3>
      <ul><li><b>Un doigt</b> : déplacer · <b>deux doigts</b> : zoomer et pivoter</li>
      <li><b>Deux doigts vers le haut/bas</b> : incliner · <b>toucher</b> : analyser un point</li></ul>`,
    aboutHtml: `
      <p>Outil citoyen pour visualiser l’ombre portée du projet du 800, boul. Henri-Bourassa Ouest sur les maisons voisines, à toute heure et toute date.</p>
      <h3>Sources</h3>
      <ul><li><b>Projet</b> : plan d’implantation phase 2 (Atelier Chaloub), diapo 21 de la consultation publique du 26 juin 2025. Positions géoréférencées sur les limites cadastrales (erreur &lt; 1 m); hauteurs selon les étiquettes « HAUTEUR » du plan.</li>
      <li><b>Bâtiments existants</b> : empreintes © contributeurs OpenStreetMap (ODbL); nombre d’étages : rôle d’évaluation foncière, Ville de Montréal (CC BY 4.0).</li>
      <li><b>Soleil et lune</b> : éphémérides calculées (précision ≈ 0,3°), heure de l’Est avec heure avancée.</li></ul>
      <h3>Hypothèses</h3>
      <ul><li>Volumes du projet = enveloppe maximale du plan (sans retraits de façade) : hypothèse prudente.</li>
      <li>Maisons modélisées en volumes simples : 1 étage ≈ 5,2 m, 2 étages ≈ 8,1 m, 3 étages ≈ 10,7 m.</li>
      <li>Terrain plat; arbres : hauteur et couronne estimées, feuillage de mai à octobre.</li>
      <li>Clôtures supposées autour des cours arrière qui touchent le terrain du projet (ligne arrière et côtés jusqu’à la maison), au choix : grillage 5 pi (~15 % opaque), piquets 5 pi (50 %) ou bois plein 6 pi. Elles comptent comme ombre existante seulement si « Inclure arbres et clôtures » est activé (désactivé par défaut).</li>
      <li>Une surface orientée à l’opposé du soleil est comptée à l’ombre.</li></ul>
      <p class="muted">Simulation indicative, non officielle. Le projet final peut différer du plan présenté.</p>`,
  },
  en: {
    title: 'Sunlight simulator',
    subtitle: '800 Henri-Bourassa Blvd W.',
    loading: 'Loading 3D model…',
    now: 'Now',
    play: 'Play', pause: 'Pause',
    speed: 'Speed',
    sunrise: 'Sunrise', sunset: 'Sunset',
    with: 'With project', without: 'Without project',
    showBuildings: 'Show buildings', hideBuildings: 'Hide buildings', projectVisible: 'Proposed project visible',
    treeZoneLabel: 'Tree preservation zone', treeZoneToggle: 'Tree preservation zone',
    layers: 'Layers', mode3d: '3D volumes', modeFlat: 'Flat plan',
    base: 'Base map', baseMap: 'Map', baseSat: 'Satellite',
    estFootprint: 'Estimated footprint (missing from OpenStreetMap)', sillPoint: 'window bottom (7 ft)', recent: 'Recent', kitchenNearby: 'Near the project',
    detailTrees: 'Detailed trees (from photos)',
    trees: 'Trees', fences: 'Backyard fences', fenceType: 'Fence type', fenceWire: 'Wire 5 ft', fencePicket: 'Picket 5 ft', fenceWood: 'Solid wood 6 ft', treesCalc: 'Include trees and fences in shade calculations',
    planGround: 'Project plan on ground', labels: 'Numbers & labels', flatShadows: 'Shadows in flat mode',
    sunPath: 'Sun path',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', compass: 'Reset north', tilt2d: '2D view', tilt3d: '3D view',
    kitchen: 'Kitchen view', kitchenTitle: 'Kitchen view mode', kitchenPick: 'Pick an address',
    yardView: 'Backyard view', yardModeTitle: 'Backyard view mode', yardModeDesc: 'Stand in the middle of a house’s backyard (eyes at 5 ft 8 in).', yardPoint: 'centre of the yard, ground level',
    vrTitle: 'Virtual reality (360°)', vrDesc: 'Export this viewpoint for a VR headset (Meta Quest, etc.).',
    vrImage: 'Export current view as VR image', vrVideo: 'Export current day and view as VR video (1 h/s)',
    vrNoVideo: 'VR video needs Chrome or Edge on a computer.', vrCancel: 'Cancel',
    vrRenderingImg: 'Rendering the 360° image…', vrRenderingVid: 'Rendering the 360° video…', vrDone: 'File saved to your downloads.',
    vrCancelled: 'Export cancelled.', vrFailed: 'Export failed',
    vrHelp: 'To view it on a Meta Quest: copy the file to the headset (USB cable or the Meta Horizon app), then open it in Files or Gallery; it plays in 360°.',
    kitchenModeTitle: 'Kitchen window view mode', kitchenModeDesc: 'See the project from a house’s back window.',
    kitchenSearch: 'Number or street…', kitchenHint: 'Drag to look around',
    close: 'Close', exit: 'Exit', floorGround: 'Ground floor', floorUp: 'Upper floor', windowFrame: 'Window frame',
    hintTap: 'Tap or click any point (yard, wall, roof, window) to compute its sunlight.',
    pointGround: 'Ground point', pointWall: 'Point on a wall', pointRoof: 'Point on a roof', pointProject: 'Project building',
    shadeToday: 'Shade this day', addedByProject: 'added by the project', daylight: 'Day length',
    shadeWith: 'Shade with project', shadeWithout: 'Shade without', added: 'Added',
    start: 'Start', end: 'End', intervals: 'Shade periods', none: 'None', allDay: 'All day',
    table: 'Yearly table', date: 'Date', annual: 'Daily shade over the year',
    month1: '1st', summerSol: 'Summer solstice', winterSol: 'Winter solstice', selectedDay: 'Selected day',
    share: 'Share', copied: 'Link copied to clipboard', clear: 'Clear',
    openKitchen: 'Window view', lit: 'In sunlight', shaded: 'In shade', night: 'Night',
    storeys: 'st.', storeysLong: 'storeys', builtIn: 'built', height: 'height',
    commercial: 'Ground-floor retail', social: 'social housing',
    help: 'Help', helpTitle: 'Controls',
    about: 'About', aboutTitle: 'About this simulator',
    moon: 'Moon', sun: 'Sun', alt: 'alt.', az: 'az.',
    legendLit: 'Sun', legendExisting: 'Existing shade', legendAdded: 'Shade added by project',
    computing: 'Computing…', h: 'h', min: 'min',
    skip: 'Skip',
    satAttrib: 'Imagery © Esri, Maxar, Earthstar Geographics',
    lang: 'Français',
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    helpHtml: `
      <h3>Mouse</h3>
      <ul><li><b>Drag</b>: pan the map</li>
      <li><b>Right-drag</b> or <b>Ctrl + drag</b>: rotate and tilt</li>
      <li><b>Wheel</b>: zoom (toward cursor) · <b>double-click</b>: zoom in</li>
      <li><b>Click</b>: analyse sunlight at a point</li></ul>
      <h3>Keyboard</h3>
      <ul><li><b>Arrows</b>: pan · <b>Shift + arrows</b>: rotate / tilt</li>
      <li><b>+ / −</b>: zoom · <b>N</b>: north up · <b>U</b>: 2D / 3D view</li>
      <li><b>Space</b>: play / pause · <b>[ / ]</b>: ±15 min · <b>Esc</b>: exit kitchen view</li></ul>
      <h3>Touch</h3>
      <ul><li><b>One finger</b>: pan · <b>two fingers</b>: zoom and rotate</li>
      <li><b>Two fingers up/down</b>: tilt · <b>tap</b>: analyse a point</li></ul>`,
    aboutHtml: `
      <p>A community tool to visualise the shadows cast by the 800 Henri-Bourassa Blvd West project on neighbouring homes, at any time and date.</p>
      <h3>Sources</h3>
      <ul><li><b>Project</b>: phase-2 site plan (Atelier Chaloub), slide 21 of the 26 June 2025 public consultation. Georeferenced on the cadastral lot lines (error &lt; 1 m); heights from the plan's “HAUTEUR” labels.</li>
      <li><b>Existing buildings</b>: footprints © OpenStreetMap contributors (ODbL); storey counts: Ville de Montréal property assessment roll (CC BY 4.0).</li>
      <li><b>Sun and moon</b>: computed ephemerides (≈0.3° accuracy), Eastern Time with DST.</li></ul>
      <h3>Assumptions</h3>
      <ul><li>Project volumes = maximum envelope of the plan (no façade setbacks): a conservative assumption.</li>
      <li>Houses modelled as simple volumes: 1 storey ≈ 5.2 m, 2 storeys ≈ 8.1 m, 3 storeys ≈ 10.7 m.</li>
      <li>Flat terrain; tree height and crown estimated, foliage May to October.</li>
      <li>Fences assumed around the backyards that touch the project lot (rear line and sides up to the house), selectable: wire 5 ft (~15 % opaque), picket 5 ft (50 %) or solid wood 6 ft. They count as existing shade only when “Include trees and fences” is on (off by default).</li>
      <li>A surface facing away from the sun counts as shaded.</li></ul>
      <p class="muted">Indicative, unofficial simulation. The final project may differ from the plan presented.</p>`,
  },
};

let lang = (() => {
  try { const s = localStorage.getItem('lang'); if (s === 'fr' || s === 'en') return s; } catch (e) { /* ignore */ }
  return (navigator.language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr';
})();

export const getLang = () => lang;
export function setLang(l) {
  lang = l;
  try { localStorage.setItem('lang', l); } catch (e) { /* ignore */ }
  document.documentElement.lang = l;
  applyI18n();
}
export const t = (k) => (STR[lang][k] ?? STR.fr[k] ?? k);
export const locale = () => (lang === 'fr' ? 'fr-CA' : 'en-CA');

export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); el.setAttribute('aria-label', t(el.dataset.i18nTitle)); });
  root.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
}

export function fmtDur(min) {
  if (min == null) return '—';
  min = Math.round(min);
  const h = Math.floor(min / 60), m = min % 60;
  if (h === 0) return `${m} ${t('min')}`;
  return lang === 'fr' ? `${h} h ${String(m).padStart(2, '0')}` : `${h}h ${String(m).padStart(2, '0')}m`;
}
export function fmtClock(min) {
  if (min == null) return '—';
  min = Math.round(min);
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return lang === 'fr' ? `${h} h ${String(m).padStart(2, '0')}` : `${h}:${String(m).padStart(2, '0')}`;
}
export function fmtDate(m, d, long = false) {
  const mm = t('months')[m - 1];
  if (lang === 'fr') return d === 1 && !long ? `1er ${mm}` : `${d} ${mm}`;
  return `${mm} ${d}`;
}
