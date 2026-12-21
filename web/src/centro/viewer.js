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
const labels = { modern: 'Moderna', shopfront: 'Comercio', obstructed: 'Obstrucción' };
let current = Math.max(
    0,
    info.walls.findIndex((w) => w.window)
  ),
  frame = () => {};
const models = {};
const paired = info.walls.filter((w) => !w.status.startsWith('insufficient-'));
const corroborated = info.walls.filter((w) => w.window);
const totalWidth = (walls) => fmt(walls.reduce((sum, w) => sum + w.sizeM[0], 0));
const buildings = Object.keys(info.buildings).length;
$('source').href = 'https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/' + info.run;
$('date').textContent =
  'Mapillary · ' + new Date(info.date).toLocaleDateString('es-UY', { timeZone: 'UTC', dateStyle: 'medium' });
$('photos').textContent = info.counts.usableImages + ' de ' + info.counts.requested;
$('comparable').textContent = paired.length + ' de ' + info.walls.length;
$('matches').textContent = corroborated.length;
$('intro').textContent = corroborated.length
  ? 'Dos fotos coinciden en una posible ventana en C1. El modelo se conservó porque ninguna abertura coincide lo suficiente con esa detección.'
  : 'El análisis conservó los modelos de ambos edificios. Ningún detalle obtuvo el respaldo de dos fotos que exige el sistema para modificar el modelo.';
$('coverage').textContent = buildings + ' edificios · ' + totalWidth(info.walls) + ' m de fachada';
$('limits').textContent =
  'Se calibraron ' +
  info.counts.calibrated +
  ' fotos. Los tramos con vistas comparables suman ' +
  totalWidth(paired) +
  ' m. El análisis cubre hasta el 90 % de la altura de cada tramo, con un máximo de 12 m.';
$('context').textContent =
  'Sector ' +
  info.tile +
  ' · La vista general contiene ' +
  info.panels +
  ' tramos. El encuadre individual aísla el edificio seleccionado. Las alturas corresponden al modelo, que iguala cornisas en muros contiguos.';

// Coordinates are in metres along the rendered facade and up from its base.
function compare(wall) {
  const [x, y, width, height] = wall.window.rectM;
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
  const w = info.walls[current],
    v = w.views,
    hits = v.reduce((s, r) => s + r.localized, 0);
  $('title').textContent = types[info.buildings[w.label[0]].typology];
  $('dim').textContent = fmt(w.sizeM[0]) + ' m de ancho × ' + fmt(w.sizeM[1]) + ' m de alto';
  $('comparison').hidden = !w.window;
  $('evidence').hidden = !corroborated.length || Boolean(w.window);
  if (corroborated.length) {
    $('evidence').textContent = 'Volver a la detección de ' + corroborated[0].label;
    $('evidence').onclick = () => choose(info.walls.indexOf(corroborated[0]));
  }
  if (w.window) {
    const nearest = compare(w);
    $('badge').textContent = 'Ventana sin ajuste';
    $('summary').textContent =
      'Dos tomas separadas por ' +
      fmt(w.window.baselineM) +
      ' m dieron una superposición del ' +
      fmt(w.window.iou * 100, 1) +
      ' %. El acuerdo entre vistas no determina la precisión real.';
    $('metric').textContent =
      'Superposición con el modelo: ' +
      fmt(nearest.iou * 100, 1) +
      ' % (mínimo 25 %). Distancia entre centros: ' +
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
    $('summary').textContent = v.some((a) => a.family)
      ? 'Una vista sugirió un frente comercial. Las otras dos no lo confirmaron.'
      : 'Las fotos no respaldaron una misma tipología. ' +
        (hits ? 'Detecciones sin corroborar: ' + hits + '.' : 'No hubo detalles localizados.');
  }
  const votes = $('votes');
  votes.replaceChildren();
  for (const id of w.sources) {
    const vote = v.find((entry) => entry.imageId === id);
    const row = votes.insertRow();
    const link = document.createElement('a');
    link.href = 'https://www.mapillary.com/app/?pKey=' + id + '&focus=photo';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.title = id;
    link.textContent = id.slice(0, 5) + '…';
    row.insertCell().append(link);
    row.insertCell().textContent = vote ? fmt(vote.coverage * 100, 1) + ' %' : '—';
    row.insertCell().textContent = vote ? labels[vote.first] : '—';
    row.insertCell().textContent = vote ? vote.localized : '—';
  }
  frame(zoom);
}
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
    Object.entries(info.lods).map(async ([level, asset]) => {
      const gltf = await loader.loadAsync('./' + asset.path);
      models[level] = gltf.scene;
      scene.add(gltf.scene);
    })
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
    const owner = info.buildings[info.walls[current].label[0]];
    let primitive = 0,
      triangles = 0;
    models[k].traverse((mesh) => {
      if (!mesh.isMesh) return;
      const [first, count] = focused ? owner.ranges[k][primitive] : [0, mesh.geometry.index.count / 3];
      mesh.geometry.setDrawRange(3 * first, 3 * count);
      triangles += count;
      primitive++;
    });
    for (const n in models) {
      models[n].visible = n === k;
      $(n).classList.toggle('active', n === k);
      $(n).setAttribute('aria-pressed', String(n === k));
    }
    $('count').textContent = fmt(triangles) + ' triángulos';
    draw();
  }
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
    outlines.visible = Boolean(w.window) && $('show').checked;
    if (w.window) {
      place(observed, w, axis, w.window.rectM);
      place(modeled, w, axis, compare(w).rect);
    }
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
  new ResizeObserver(() => {
    resize();
    frame(focused);
  }).observe(view);
  $('tools').removeAttribute('inert');
  $('status').remove();
}
main().catch((e) => {
  console.error(e);
  $('status').textContent =
    'No se pudo cargar el modelo. Revisá tu conexión y la compatibilidad con WebGL 2.';
});
