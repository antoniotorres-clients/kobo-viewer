// Map of submissions. The library comes from this site, the background from OpenFreeMap or EOX
// (never beyond zoom 14, see geo.js). Points are drawn in the browser and are never part of a
// request.
import { el } from './charts.js';
import { limitStyle, MAX_TILE_ZOOM } from './geo.js';
import { tx } from './i18n.js';

const LIBRARY = '../vendor/maplibre-gl/maplibre-gl.mjs';
const STREETS = 'https://tiles.openfreemap.org/styles/positron';
// EOX licenses only the 2016 mosaic as CC BY 4.0; the 2018 and later ones exclude commercial use.
const SATELLITE = 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg';

// Written here instead of taken from the tile servers, so no third-party HTML enters the page.
const CREDITS = {
  streets: [['OpenFreeMap', 'https://openfreemap.org'], ['© OpenMapTiles', 'https://www.openmaptiles.org/'],
    ['Data from OpenStreetMap', 'https://www.openstreetmap.org/copyright']],
  satellite: [['EOxCloudless', 'https://cloudless.eox.at'],
    ['by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016 & 2017)', 'https://eox.at'],
    ['CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/'], ['EOX::Maps', 'https://maps.eox.at']],
};

const LOCALE = {
  'NavigationControl.ZoomIn': tx`Aproximar`,
  'NavigationControl.ZoomOut': tx`Afastar`,
  'Popup.Close': tx`Fechar`,
  'Map.Title': tx`Mapa`,
  'CooperativeGesturesHandler.WindowsHelpText': tx`Usa Ctrl + roda do rato para aproximar o mapa`,
  'CooperativeGesturesHandler.MacHelpText': tx`Usa ⌘ + deslocamento para aproximar o mapa`,
  'CooperativeGesturesHandler.MobileHelpText': tx`Usa dois dedos para mover o mapa`,
};

let library = null;
function loadLibrary() {
  if (!document.getElementById('maplibreCss')) {
    const link = el('link');
    link.id = 'maplibreCss';
    link.rel = 'stylesheet';
    link.href = new URL('../vendor/maplibre-gl/maplibre-gl.css', import.meta.url).href;
    document.head.append(link);
  }
  library ||= import(LIBRARY).catch((err) => { library = null; throw err; });
  return library;
}

const EMPTY = { version: 8, sources: {}, layers: [{ id: 'empty', type: 'background', paint: { 'background-color': '#efe9e5' } }] };

async function background(base) {
  if (base === 'satellite') {
    return { ...EMPTY,
      sources: { eox: { type: 'raster', tiles: [SATELLITE], tileSize: 256, maxzoom: MAX_TILE_ZOOM } },
      layers: [...EMPTY.layers, { id: 'eox', type: 'raster', source: 'eox' }] };
  }
  const res = await fetch(STREETS, { credentials: 'omit', signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return limitStyle(await res.json());
}

const collection = (points) => ({
  type: 'FeatureCollection',
  features: points.map((p, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { i, color: p.color, ...(p.radius ? { radius: p.radius } : {}) } })), // radius: count places only
});

// onNotice(text) reports a missing background; an empty text clears it.
export async function createMap(host, { points, base, describe, onNotice }) {
  const { Map: GlMap, Popup, NavigationControl, LngLatBounds } = await loadLibrary();
  let current = points;
  let popup = null;
  let turn = 0;

  const bounds = new LngLatBounds();
  for (const p of points) bounds.extend([p.lon, p.lat]);
  const map = new GlMap({
    container: host, style: EMPTY, bounds, fitBoundsOptions: { padding: 48, maxZoom: 14 }, maxZoom: 17,
    attributionControl: false, cooperativeGestures: true, dragRotate: false, pitchWithRotate: false, locale: LOCALE,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), 'top-right');
  const credits = el('div', 'mapcredits');
  host.append(credits);

  const withPoints = (style) => ({ ...style,
    sources: { ...style.sources, submissions: { type: 'geojson', data: collection(current) } },
    layers: [...style.layers, { id: 'submissions', type: 'circle', source: 'submissions',
      paint: { 'circle-radius': ['coalesce', ['get', 'radius'], 6], 'circle-color': ['get', 'color'], 'circle-stroke-width': 2,
        'circle-stroke-color': ['case', ['==', ['get', 'color'], '#ffffff'], '#3a3633', '#ffffff'] } }] });

  async function setBase(next) {
    const mine = ++turn;
    onNotice('');
    let style = EMPTY;
    try { style = await background(next); } catch { if (mine === turn) onNotice(tx`O fundo do mapa não está disponível. Os pontos mantêm a posição.`); }
    if (mine !== turn) return;
    credits.textContent = '';
    if (style !== EMPTY) for (const [text, href] of CREDITS[next]) {
      const a = el('a', null, text);
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      credits.append(a, ' ');
    }
    map.setStyle(withPoints(style), { diff: false });
  }

  map.on('error', (e) => { if (e.sourceId && e.sourceId !== 'submissions') onNotice(tx`Parte do fundo do mapa não carregou. Os pontos mantêm a posição.`); });
  map.on('click', 'submissions', (e) => {
    const p = current[e.features[0].properties.i];
    const box = el('div', 'mappop');
    for (const line of describe(p)) box.append(el('div', null, line));
    popup?.remove();
    popup = new Popup({ maxWidth: '260px' }).setLngLat([p.lon, p.lat]).setDOMContent(box).addTo(map);
  });
  map.on('mouseenter', 'submissions', () => { map.getCanvas().style.cursor = 'pointer'; });
  map.on('mouseleave', 'submissions', () => { map.getCanvas().style.cursor = ''; });

  await setBase(base);
  return {
    setBase,
    setPoints(next) {
      current = next;
      popup?.remove();
      map.getSource('submissions')?.setData(collection(next));
    },
    // The map as it is on the screen, for the PDF report. A drawing can only be read right after it is made.
    async image() {
      if (!map.loaded()) await new Promise((done) => { map.once('idle', done); setTimeout(done, 5000); });
      return new Promise((done) => { map.once('render', () => done(map.getCanvas().toDataURL())); map.triggerRepaint(); });
    },
    remove() { turn++; map.remove(); credits.remove(); },
  };
}
