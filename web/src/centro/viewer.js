import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import info from './review.json';
const types = { 'deco-block': 'Bloque art déco', 'balcony-tower': 'Torre con balcones' };
const $ = (id) => document.getElementById(id);
const fmt = (n, d = 2) => n.toLocaleString('es-UY', { maximumFractionDigits: d });
const labels = { modern: 'Moderna', shopfront: 'Comercio', obstructed: 'Obstrucción' };
let current = 0,
  frame = () => {};
const models = {};
info.walls.forEach((w, i) => $('pick').add(new Option(w.label + '  ·  ' + w.wallId.slice(0, 8), i)));
function choose(i, zoom = true) {
  current = (i + info.walls.length) % info.walls.length;
  $('pick').selectedIndex = current;
  const w = info.walls[current],
    v = w.views,
    hits = v.reduce((s, r) => s + r.localized, 0);
  $('title').textContent = types[info.buildings[w.label[0]].typology];
  $('dim').textContent = fmt(w.sizeM[0]) + ' m de ancho × ' + fmt(w.sizeM[1]) + ' m de alto';
  $('badge').textContent = v.length ? 'Tipología incierta' : 'Vistas insuficientes';
  $('summary').textContent = !v.length
    ? 'No se obtuvo un par de vistas que cumpliera los requisitos geométricos y de visibilidad. No se clasificó este tramo.'
    : hits
      ? 'Hubo tres detecciones repartidas entre dos vistas. Ninguna coincidió lo suficiente para modificar la geometría.'
      : v.some((a) => a.family)
        ? 'Una vista sugirió un frente comercial. Las otras dos no lo confirmaron. No hubo detalles localizados.'
        : 'Las dos vistas sugirieron categorías distintas. Ninguna superó el margen mínimo de clasificación. No hubo detalles localizados.';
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
choose(0, false);
async function main() {
  const view = $('view'),
    renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  view.append(renderer.domElement);
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(36, 1, 0.1, 400);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.minDistance = 3;
  controls.maxDistance = 175;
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
    marker.position.y += 6;
    marker.rotation.y = Math.atan2(normal.x, normal.z);
    marker.scale.set(w.sizeM[0], 12, 1);
    focused = zoom;
    mode(level);
    if (zoom) {
      controls.target.copy(marker.position);
      camera.position
        .copy(controls.target)
        .addScaledVector(normal, Math.max(view.clientWidth < 450 ? 34 : 26, 13 / camera.aspect));
      camera.position.y += 1;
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
  frame(current !== 0);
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
