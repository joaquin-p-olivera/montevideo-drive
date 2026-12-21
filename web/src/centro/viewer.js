import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
const info = JSON.parse(document.getElementById('review').textContent);
const types = {
  'historic-block': 'Edificio historicista',
  'deco-block': 'Bloque art déco',
  'balcony-tower': 'Torre con balcones',
};
const $ = (id) => document.getElementById(id);
const fmt = (n, d = 2) => n.toLocaleString('es-UY', { maximumFractionDigits: d });
const labels = {
  modern: 'Moderna',
  shopfront: 'Comercio',
  obstructed: 'Obstrucción',
  ornamented: 'Ornamentada',
  house: 'Casa',
  industrial: 'Industrial',
};
const origins = { indexed: 'Original', batch: 'Del lote', inventory: 'Nueva' };
const runs = 'https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/';
const { recovery } = info;
const models = {};
const original = info.walls.map((w) => ({ ...w, details: w.window ? [w.window] : [] }));
const updated = original.map((w) => ({ ...w, ...recovery.walls[w.wallId] }));
const comparable = (walls) => walls.filter((w) => !w.status.startsWith('insufficient-'));
const totalWidth = (walls) => fmt(walls.reduce((sum, w) => sum + w.sizeM[0], 0));
const isEdit = (detail) => ['aligned', 'repositioned'].includes(detail.action);
const stats = (walls, counts) => {
  const details = walls.flatMap((w) => w.details);
  return {
    photos: counts.usableImages + ' de ' + counts.requested,
    comparable: comparable(walls).length + ' de ' + walls.length,
    matches: details.filter((d) => d.kind === 'window').length,
    edits: details.filter(isEdit).length,
  };
};
const baseline = stats(original, info.counts);
const latest = stats(updated, recovery.counts);
let enhanced = true;
let current = Math.max(
  0,
  updated.findIndex((w) => w.details.some(isEdit))
);
let frame = () => {};
let changeModel = () => {};
const dateLabel = (day) =>
  new Date(day).toLocaleDateString('es-UY', { timeZone: 'UTC', dateStyle: 'medium' });
$('source').href = runs + info.run;
$('refresh').href = runs + recovery.run;
$('coverage').textContent =
  Object.keys(info.buildings).length + ' edificios · ' + totalWidth(original) + ' m de fachada';
$('context').textContent =
  'Sector ' +
  info.tile +
  ' · La vista general contiene ' +
  info.panels +
  ' tramos. El encuadre individual aísla el edificio seleccionado. El análisis cubre hasta el 90 % de la altura de cada tramo, con un máximo de 12 m.';
function describe() {
  const walls = enhanced ? updated : original;
  const selected = enhanced ? latest : baseline;
  const counts = enhanced ? recovery.counts : info.counts;
  for (const key of Object.keys(baseline)) {
    $(key).textContent = selected[key];
    $(key + '-before').textContent =
      (enhanced ? 'Original · ' : 'Con búsqueda · ') + (enhanced ? baseline[key] : latest[key]);
  }
  $('original').setAttribute('aria-pressed', String(!enhanced));
  $('updated').setAttribute('aria-pressed', String(enhanced));
  $('limits').textContent =
    'Se calibraron ' +
    counts.calibrated +
    ' fotos. Los tramos con vistas comparables suman ' +
    totalWidth(comparable(walls)) +
    ' m. Se analizaron ' +
    walls.reduce((n, w) => n + w.views.length, 0) +
    ' vistas de tramos individuales.';

  const near = enhanced && recovery.near ? recovery.near : info.lods.near;
  const { edits } = selected;
  const hits = walls.reduce((sum, w) => sum + w.views.reduce((n, v) => n + v.localized, 0), 0);
  $('match-label').textContent =
    selected.matches === 1 ? 'ventana con dos vistas' : 'ventanas con dos vistas';
  $('edit-label').textContent = edits === 1 ? 'ajuste aplicado' : 'ajustes aplicados';
  $('intro').textContent =
    'La búsqueda sumó ' +
    recovery.counts.supplementalRequested +
    ' fotos. ' +
    (latest.edits
      ? 'En C1, la nueva regla de ajuste reubicó una ventana con las mismas dos fotos originales. Alterná las versiones para comparar.'
      : 'Ninguna abertura obtuvo confirmación desde dos posiciones. Se conservaron los modelos originales.');
  $('outcome').textContent = edits ? 'Cambio solo en el modelo cercano' : 'Geometría sin cambios';
  $('geometry').textContent =
    'Triángulos en la vista general · ' +
    fmt(near.triangles) +
    ' de cerca y ' +
    fmt(info.lods.far.triangles) +
    ' de lejos. ' +
    (edits ? 'El ajuste suma ' + fmt(near.triangles - info.lods.near.triangles) + ' triángulos. ' : '') +
    'Se mantuvieron las tipologías.';
  $('accuracy').textContent =
    'Se registraron ' +
    hits +
    ' detecciones individuales. La coincidencia entre fotos no mide la precisión real. Falta verificar las dimensiones en una referencia independiente.';
  if (counts.saturatedInventories)
    $('limits').textContent += ' El inventario alcanzó su límite. La búsqueda puede ser incompleta.';
}
function showViews(w, views, selected) {
  const votes = $('votes');
  votes.replaceChildren();
  const ids = [...new Set([...w.sources, ...views.map((v) => v.imageId)])];
  const dates = [...new Set([info.date, ...views.map((v) => v.date || info.date)])].sort();
  $('date').textContent = 'Mapillary · ' + dates.map(dateLabel).join(' · ');
  for (const id of ids) {
    const vote = views.find((v) => v.imageId === id);
    const row = votes.insertRow();
    if (selected?.imageIds.includes(id)) row.classList.add('pair');
    const link = document.createElement('a');
    link.href = 'https://www.mapillary.com/app/?pKey=' + id + '&focus=photo';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = id + ' · ' + dateLabel(vote?.date || info.date);
    link.textContent = id.slice(0, 5) + '…';
    row.insertCell().append(link);
    row.insertCell().textContent = vote ? fmt(vote.coverage * 100, 1) + ' %' : '—';
    row.insertCell().textContent = origins[vote?.origin || 'indexed'];
    row.insertCell().textContent = vote ? labels[vote.first] : '—';
    row.insertCell().textContent = vote ? vote.localized : '—';
  }
}
// Coordinates are in metres along the rendered facade and up from its base.
function compare(wall, detail) {
  const [x, y, width, height] = detail.rectM;
  const overlaps = wall.modeledWindows.map((rect) => {
    const [a, b, c, d] = rect;
    const intersection =
      Math.max(0, Math.min(x + width, a + c) - Math.max(x, a)) *
      Math.max(0, Math.min(y + height, b + d) - Math.max(y, b));
    return {
      rect,
      iou: intersection / (width * height + c * d - intersection),
      distance: Math.hypot(x + width / 2 - a - c / 2, y + height / 2 - b - d / 2),
    };
  });
  return overlaps.sort((a, b) => b.iou - a.iou || a.distance - b.distance)[0];
}

info.walls.forEach((w, i) => $('pick').add(new Option(w.label + '  ·  ' + w.wallId.slice(0, 8), i)));
function choose(i, zoom = true) {
  current = (i + info.walls.length) % info.walls.length;
  $('pick').selectedIndex = current;
  const walls = enhanced ? updated : original,
    w = walls[current],
    detail = w.details.find((d) => d.kind === 'window'),
    evidence = walls.findIndex((row) => row.details.some((d) => d.kind === 'window')),
    v = w.views,
    hits = v.reduce((s, r) => s + r.localized, 0);
  $('title').textContent = types[info.buildings[w.label[0]].typology];
  $('dim').textContent = fmt(w.sizeM[0]) + ' m de ancho × ' + fmt(w.sizeM[1]) + ' m de alto';

  $('comparison').hidden = !detail;
  $('evidence').hidden = evidence < 0 || Boolean(detail);
  if (evidence >= 0) {
    $('evidence').textContent = 'Volver a la detección de ' + walls[evidence].label;
    $('evidence').onclick = () => choose(evidence);
  }
  if (detail) {
    const nearest = compare(w, detail);
    $('badge').textContent = isEdit(detail) ? 'Ventana ajustada · Cerca' : 'Ventana sin ajuste';
    $('summary').textContent =
      'Dos tomas separadas por ' +
      fmt(detail.baselineM) +
      ' m coinciden en un ' +
      fmt(detail.iou * 100, 1) +
      ' % del área combinada. La tipología sigue sin confirmarse.';
    $('metric').textContent =
      'Superposición con el modelo original del ' +
      fmt(nearest.iou * 100, 1) +
      ' %. ' +
      (isEdit(detail) ? 'El centro se desplazó ' : 'El mínimo era 25 %. Distancia entre centros de ') +
      fmt(nearest.distance) +
      ' m.';
  } else if (w.status === 'insufficient-views') {
    $('badge').textContent = 'Vistas insuficientes';
    $('summary').textContent =
      'No se obtuvo un par de vistas que cumpliera los requisitos geométricos y de visibilidad. No se clasificó este tramo.';
  } else if (w.status === 'insufficient-overlap') {
    $('badge').textContent = 'Sin par comparable';
    $('summary').textContent =
      'Las vistas seleccionadas no pasaron la comprobación de área compartida y contenido independiente.';
  } else {
    $('badge').textContent = 'Tipología incierta';

    $('summary').textContent =
      'Las fotos no respaldaron una misma tipología. ' +
      (hits ? 'Detecciones sin corroborar · ' + hits + '.' : 'No hubo detalles localizados.');
  }
  showViews(w, v, detail);
  if (zoom === null) changeModel();
  else frame(zoom);
}
function setVersion(value) {
  enhanced = value;
  describe();
  choose(current, null);
}
$('original').onclick = () => setVersion(false);
$('updated').onclick = () => setVersion(true);
describe();
$('pick').onchange = () => choose(+$('pick').value);
$('prev').onclick = () => choose(current - 1);
$('next').onclick = () => choose(current + 1);
choose(current, Boolean(info.walls[current].window));
async function main() {
  const view = $('view'),
    renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  view.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 0.1, 1400);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minDistance = 3;
  controls.maxDistance = 1000;
  controls.maxPolarAngle = Math.PI * 0.55;
  const sun = new T.DirectionalLight(0xfff0db, 2.3);
  sun.position.set(-5, 12, 10);
  scene.add(sun, new T.HemisphereLight(0xf3faff, 0xffebd6, 1.8));
  const loader = new GLTFLoader();
  await Promise.all(
    Object.entries(recovery.near ? { ...info.lods, proposal: recovery.near } : info.lods).map(
      async ([level, asset]) => {
        const gltf = await loader.loadAsync('./' + asset.path);
        models[level] = gltf.scene;
        scene.add(gltf.scene);
      }
    )
  );
  const marker = new T.Mesh(
    new T.PlaneGeometry(1, 1),
    new T.MeshBasicMaterial({
      color: 0xff7800,
      transparent: true,
      opacity: 0.13,
      depthTest: false,
      side: T.DoubleSide,
    })
  );
  const border = new T.LineSegments(
    new T.EdgesGeometry(marker.geometry),
    new T.LineBasicMaterial({ color: 0xff6800, transparent: true, depthTest: false })
  );
  marker.add(border);
  border.renderOrder = 3;
  marker.renderOrder = 2;
  scene.add(marker);
  // These outlines are an inspection overlay. Never modify the loaded GLBs.
  const outlines = new T.Group();
  scene.add(outlines);
  function outline(color) {
    const ring = new T.Shape();
    ring.moveTo(0, 0);
    ring.lineTo(0, 1);
    ring.lineTo(1, 1);
    ring.lineTo(1, 0);
    ring.closePath();
    const cutout = new T.Path();
    cutout.moveTo(0.045, 0.045);
    cutout.lineTo(0.955, 0.045);
    cutout.lineTo(0.955, 0.955);
    cutout.lineTo(0.045, 0.955);
    cutout.closePath();
    ring.holes.push(cutout);
    const mesh = new T.Mesh(
      new T.ShapeGeometry(ring),
      new T.MeshBasicMaterial({ color, depthTest: false, transparent: true, side: T.DoubleSide })
    );
    mesh.renderOrder = 4;
    outlines.add(mesh);
    return mesh;
  }
  const observed = outline(0x00e8ff);
  const modeled = outline(0xff3384);
  function place(mesh, wall, axis, rect) {
    const [x, y, width, height] = rect;
    mesh.position.set(...wall.baseLocal).addScaledVector(axis, x);
    mesh.position.y += y;
    mesh.rotation.y = marker.rotation.y;
    mesh.scale.set(width, height, 1);
  }
  $('show').onchange = () => {
    outlines.visible = $('show').checked;
    draw();
  };
  // Coalesce camera and geometry updates without a continuous render loop.
  let pending = false;
  function draw() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      renderer.render(scene, camera);
    });
  }
  let level = 'near';
  function mode(k) {
    level = k;
    // The exporter groups each owner's triangles contiguously within each primitive.
    const code = info.walls[current].label[0];
    const proposal = enhanced && k === 'near' && recovery.near;
    const key = proposal ? 'proposal' : k;
    const ranges = proposal ? recovery.ranges[code] : info.buildings[code].ranges[k];
    $('stage').textContent =
      k === 'far' ? 'Lejano sin cambios' : proposal ? 'Propuesta' : enhanced ? 'Sin cambios' : 'Original';
    let primitive = 0,
      triangles = 0;
    models[key].traverse((mesh) => {
      if (!mesh.isMesh) return;
      const [first, count] = focused ? ranges[primitive] : [0, mesh.geometry.index.count / 3];
      mesh.geometry.setDrawRange(3 * first, 3 * count);
      triangles += count;
      primitive++;
    });
    for (const n in models) models[n].visible = n === key;
    for (const n of ['near', 'far']) {
      $(n).classList.toggle('active', n === k);
      $(n).setAttribute('aria-pressed', String(n === k));
    }
    $('count').textContent = fmt(triangles) + ' triángulos';
    draw();
  }
  function updateOutlines() {
    const w = (enhanced ? updated : original)[current];
    const detail = w.details.find((d) => d.kind === 'window');
    outlines.visible = Boolean(detail) && $('show').checked;
    if (detail) {
      const axis = new T.Vector3(...w.right);
      place(observed, w, axis, detail.rectM);
      place(modeled, w, axis, compare(w, detail).rect);
    }
  }
  changeModel = () => {
    updateOutlines();
    mode(level);
  };
  function resize() {
    renderer.setSize(view.clientWidth, view.clientHeight, false);
    camera.aspect = view.clientWidth / view.clientHeight;
    camera.updateProjectionMatrix();
    draw();
  }
  let focused = false;
  frame = (zoom) => {
    const w = info.walls[current],
      axis = new T.Vector3(...w.right),
      normal = new T.Vector3(-axis.z, 0, axis.x);
    marker.position
      .set(...w.baseLocal)
      .addScaledVector(axis, w.sizeM[0] / 2)
      .addScaledVector(normal, 0.12);
    const limit = Math.min(12, 0.9 * w.sizeM[1]);
    marker.position.y += limit / 2;
    marker.rotation.y = Math.atan2(normal.x, normal.z);
    marker.scale.set(w.sizeM[0], limit, 1);
    updateOutlines();
    focused = zoom;
    mode(level);
    if (zoom) {
      controls.target.copy(marker.position);
      camera.position
        .copy(controls.target)
        .addScaledVector(
          normal,
          Math.max(limit * (view.clientWidth < 450 ? 3.35 : 2.53), (2.1 * w.sizeM[0]) / camera.aspect)
        );
      camera.position.y += 1;
    } else if (info.batch === 653) {
      // The five buildings span more than 200 metres along a north-south street.
      controls.target.set(186, 24, -102);
      camera.position
        .copy(controls.target)
        .addScaledVector(new T.Vector3(1, 0.22, 0), Math.max(150, 397 / camera.aspect));
    } else {
      controls.target.set(170, 46, -217);
      camera.position
        .copy(controls.target)
        .addScaledVector(new T.Vector3(0.035, 0.22, 1), Math.max(68, 105 / camera.aspect));
    }
    controls.update();
    draw();
  };
  $('near').onclick = () => mode('near');
  $('far').onclick = () => mode('far');
  $('focus').onclick = () => frame(true);
  $('reset').onclick = () => frame(false);
  controls.addEventListener('change', draw);
  resize();
  frame(Boolean(info.walls[current].window) || current !== 0);
  let width = view.clientWidth;
  new ResizeObserver(() => {
    resize();
    if (view.clientWidth !== width) frame(focused);
    width = view.clientWidth;
  }).observe(view);
  $('versions').removeAttribute('inert');
  $('tools').removeAttribute('inert');
  $('status').remove();
}
main().catch((e) => {
  console.error(e);
  $('status').textContent =
    'No se pudo cargar el modelo. Revisá tu conexión y la compatibilidad con WebGL 2.';
});
