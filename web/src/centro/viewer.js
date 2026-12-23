import { Engine } from '@babylonjs/core/Engines/engine.js';
import { Scene } from '@babylonjs/core/scene.js';
import { ImportMeshAsync } from '@babylonjs/core/Loading/sceneLoader.js';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import '@babylonjs/loaders/glTF/glTFFileLoader.js';
import '@babylonjs/loaders/glTF/2.0/glTFLoader.js';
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
  const view = $('view');
  const canvas = document.createElement('canvas');
  view.append(canvas);
  const engine = new Engine(canvas, true, { alpha: true, preserveDrawingBuffer: true });
  engine.setHardwareScalingLevel(1 / Math.min(2, devicePixelRatio));
  const scene = new Scene(engine);
  // Preserve the exported metre coordinates, primitive order and wall normals.
  scene.useRightHandedSystem = true;
  scene.clearColor = new Color4(0, 0, 0, 0);
  const camera = new ArcRotateCamera('inspection', 0, Math.PI / 2, 100, Vector3.Zero(), scene);
  camera.fov = Math.PI / 5;
  camera.minZ = 0.1;
  camera.maxZ = 1400;
  camera.lowerRadiusLimit = 3;
  camera.upperRadiusLimit = 1000;
  camera.upperBetaLimit = Math.PI * 0.55;
  camera.wheelDeltaPercentage = 0.09;
  camera.attachControl(canvas, false);
  const sun = new DirectionalLight('afternoon', new Vector3(5, -12, -10).normalize(), scene);
  sun.diffuse = new Color3(1, 0.87, 0.71);
  sun.intensity = 2.3;
  const skylight = new HemisphericLight('sky', Vector3.Up(), scene);
  skylight.diffuse = new Color3(0.9, 0.96, 1);
  skylight.groundColor = new Color3(1, 0.84, 0.68);
  skylight.intensity = 1.8;
  await Promise.all(
    Object.entries(recovery.near ? { ...info.lods, proposal: recovery.near } : info.lods).map(
      async ([level, asset]) => {
        const { meshes } = await ImportMeshAsync('./' + asset.path, scene);
        models[level] = meshes.filter((mesh) => mesh.getTotalIndices() > 0);
      }
    )
  );
  // Draw independent rings above the survey without editing the GLBs.
  // Plane coordinates start at the wall's lower left corner.
  function overlay(name, color, inset, order) {
    const mesh = new Mesh(name, scene);
    const geometry = new VertexData();
    geometry.positions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
    geometry.indices = [];
    if (inset) {
      const high = 1 - inset;
      geometry.positions.push(inset, inset, 0, high, inset, 0, high, high, 0, inset, high, 0);
      for (let i = 0; i < 4; i++) {
        const next = (i + 1) % 4;
        geometry.indices.push(i, next, next + 4, i, next + 4, i + 4);
      }
    } else geometry.indices.push(0, 1, 2, 0, 2, 3);
    geometry.applyToMesh(mesh);
    const material = new StandardMaterial(name, scene);
    material.disableLighting = true;
    material.emissiveColor = Color3.FromHexString(color);
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.depthFunction = Engine.ALWAYS;
    material.alpha = inset ? 1 : 0.13;
    material.transparencyMode = StandardMaterial.MATERIAL_ALPHABLEND;
    mesh.alphaIndex = order;
    mesh.material = material;
    mesh.renderingGroupId = 1;
    mesh.isPickable = false;
    return mesh;
  }
  const marker = overlay('wall', '#ff7800', 0, 0);
  const border = overlay('boundary', '#ff6800', 0.006, 1);
  const observed = overlay('observed', '#00e8ff', 0.045, 2);
  const modeled = overlay('modeled', '#ff3384', 0.045, 3);
  function place(mesh, wall, axis, rect) {
    const [x, y, width, height] = rect;
    mesh.position.copyFrom(Vector3.FromArray(wall.baseLocal).add(axis.scale(x)));
    mesh.position.y += y;
    mesh.rotation.y = Math.atan2(-axis.z, axis.x);
    mesh.scaling.set(width, height, 1);
  }
  $('show').onchange = () => {
    updateOutlines();
    draw();
  };
  // Redraw only for input, inertia, resizing or a changed selection.
  let pending = false;
  function draw() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      scene.render();
    });
  }
  camera.onViewMatrixChangedObservable.add(draw);
  scene.onPointerObservable.add(draw);
  canvas.addEventListener('keydown', draw);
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
    let triangles = 0;
    for (const [id, meshes] of Object.entries(models)) {
      meshes.forEach((mesh, primitive) => {
        if (id !== key) {
          mesh.setEnabled(false);
          return;
        }
        const [first, count] = focused ? ranges[primitive] : [0, mesh.getTotalIndices() / 3];
        if (
          mesh.subMeshes.length !== 1 ||
          first < 0 ||
          count < 0 ||
          3 * (first + count) > mesh.getTotalIndices()
        ) {
          throw Error('Invalid inspection range for ' + key);
        }
        mesh.subMeshes[0].indexStart = 3 * first;
        mesh.subMeshes[0].indexCount = 3 * count;
        mesh.setEnabled(count > 0);
        triangles += count;
      });
    }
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
    observed.isVisible = modeled.isVisible = Boolean(detail) && $('show').checked;
    if (detail) {
      const axis = Vector3.FromArray(w.right);
      place(observed, w, axis, detail.rectM);
      place(modeled, w, axis, compare(w, detail).rect);
    }
  }
  changeModel = () => {
    updateOutlines();
    mode(level);
  };
  function resize() {
    engine.resize();
    draw();
  }
  let focused = false;
  frame = (zoom) => {
    const w = info.walls[current],
      axis = Vector3.FromArray(w.right),
      normal = new Vector3(-axis.z, 0, axis.x);
    const limit = Math.min(12, 0.9 * w.sizeM[1]);
    for (const mesh of [marker, border]) {
      place(mesh, w, axis, [0, 0, w.sizeM[0], limit]);
      mesh.position.addInPlace(normal.scale(0.12));
    }
    updateOutlines();
    focused = zoom;
    mode(level);
    const aspect = view.clientWidth / view.clientHeight;
    let target, offset;
    if (zoom) {
      target = marker.position.add(axis.scale(w.sizeM[0] / 2));
      target.y += limit / 2;
      offset = normal.scale(
        Math.max(limit * (view.clientWidth < 450 ? 3.35 : 2.53), (2.1 * w.sizeM[0]) / aspect)
      );
      offset.y += 1;
    } else if (info.batch === 653) {
      target = new Vector3(186, 24, -102);
      offset = new Vector3(1, 0.22, 0).scale(Math.max(150, 397 / aspect));
    } else {
      target = new Vector3(170, 46, -217);
      offset = new Vector3(0.035, 0.22, 1).scale(Math.max(68, 105 / aspect));
    }
    camera.setTarget(target);
    camera.setPosition(target.add(offset));
    draw();
  };
  $('near').onclick = () => mode('near');
  $('far').onclick = () => mode('far');
  $('focus').onclick = () => frame(true);
  $('reset').onclick = () => frame(false);
  await scene.whenReadyAsync();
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
