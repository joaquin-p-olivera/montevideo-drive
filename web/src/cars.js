import { distantCar } from './distant-cars.js';
import { loadCoachwork } from './coachwork.js';
import { RollingWheels } from './rolling-wheels.js';
// Car models (original by default, Kenney CC0 with ?kenney) split into instanced material groups.
import { preparePlates, contactShade } from './car-finishes.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCarModel } from './carmodels.js';

export const CAR_MODELS = ['sedan', 'suv', 'van', 'truck', 'taxi', 'hatch', 'wagon'];
export const CAR_COLORS = [0xe9e9e6, 0xb4b7ba, 0x16181b, 0x4b4e53, 0x9e1b1b, 0x1d3f75, 0xc9b99a, 0x2f4a3a];
const PART_KEYS = ['paint', 'body', 'front', 'rear', 'glass', 'plate', 'contact'];

// Kenney cars face -Z, are ~2.5 units long and sit on y = 0: turn them to face +X and scale to real size.
const NORMALIZE = new THREE.Matrix4()
  .makeScale(1.75, 1.35, 1.2)
  .multiply(new THREE.Matrix4().makeRotationY(-Math.PI / 2));

function partOf(materialName) {
  if (materialName.startsWith('paint')) return 'paint';
  if (materialName === 'lightFront') return 'front';
  if (materialName === 'lightBack') return 'rear';
  return 'body';
}

function splitModel(root) {
  root.updateMatrixWorld(true);
  const parts = { paint: [], body: [], front: [], rear: [] };
  root.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const src = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const groups = src.groups.length
      ? src.groups
      : [{ start: 0, count: src.attributes.position.count, materialIndex: 0 }];
    for (const g of groups) {
      const mat = mats[g.materialIndex] || mats[0];
      const piece = new THREE.BufferGeometry();
      for (const name of ['position', 'normal']) {
        const a = src.attributes[name];
        piece.setAttribute(
          name,
          new THREE.BufferAttribute(
            a.array.slice(g.start * a.itemSize, (g.start + g.count) * a.itemSize),
            a.itemSize
          )
        );
      }
      piece.applyMatrix4(o.matrixWorld).applyMatrix4(NORMALIZE);
      // bake the material color into vertex colors so one material can draw every body part
      const c = mat.color || new THREE.Color(1, 1, 1);
      const isWindow = mat.name === 'window';
      const col = new Float32Array(piece.attributes.position.count * 3);
      for (let i = 0; i < col.length; i += 3) {
        col[i] = c.r;
        col[i + 1] = c.g;
        col[i + 2] = c.b;
      }
      if (isWindow) col.fill(0.03);
      piece.setAttribute('color', new THREE.BufferAttribute(col, 3));
      parts[partOf(mat.name)].push(piece);
    }
  });
  const out = {};
  for (const k of PART_KEYS) out[k] = parts[k]?.length ? mergeGeometries(parts[k]) : null;
  if (out.paint) {
    out.paint.getAttribute('color').array.fill(1);
    const joints = new Float32Array(out.paint.attributes.position.count * 3).fill(10);
    out.paint.setAttribute('doorJoints', new THREE.BufferAttribute(joints, 3));
  }
  return out;
}

// Montevideo-like fleet built procedurally (carmodels.js); the Kenney models remain as a fallback.
const PROCEDURAL = {
  sedan: 'sedan',
  suv: 'suv',
  van: 'van',
  truck: 'pickup',
  taxi: 'hatch',
  hatch: 'hatch',
  wagon: 'wagon',
};

export async function loadCarModels(base = './models', detail = false, coachwork = null) {
  if (!location.search.includes('kenney')) {
    const models = {};
    preparePlates(carMaterials.plate);
    const shapes = coachwork ? await loadCoachwork(base, coachwork.type, coachwork.version) : {};
    for (const name of CAR_MODELS) {
      const type = PROCEDURAL[name];
      models[name] = shapes[type] ?? buildCarModel(type, true, detail);
      // Taxi and hatch share the street GLB but have independent instanced colours.
      models[name].far ??= shapes[type] ? distantCar(type, detail) : buildCarModel(type, false, detail);
    }
    if (shapes.player) Object.defineProperty(models[coachwork.type], 'player', { value: shapes.player });
    console.info('[cars] GLB shapes', Object.keys(shapes).join(', '));
    return models;
  }
  const loader = new GLTFLoader();
  const models = {};
  await Promise.all(
    CAR_MODELS.filter((name) => !['hatch', 'wagon'].includes(name)).map(async (name) => {
      try {
        const gltf = await loader.loadAsync(`${base}/${name}.glb`);
        models[name] = splitModel(gltf.scene);
      } catch (err) {
        console.warn('[cars] could not load', name, err);
      }
    })
  );
  console.info('[cars] models', Object.keys(models).join(', '));
  return models;
}

export const carMaterials = {
  paint: new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.255,
    metalness: 0.38,
    clearcoat: 0.96,
    clearcoatRoughness: 0.085,
  }),
  glass: new THREE.MeshStandardMaterial({
    color: 0x1d2c37,
    vertexColors: true,
    roughness: 0.145,
    metalness: 0.29,
  }),
  contact: contactShade(),
  plate: new THREE.MeshStandardMaterial({ roughness: 0.45 }),
  body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 }),
  front: new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.3,
    emissive: 0xfff1d6,
    emissiveIntensity: 0,
  }),
  rear: new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.3,
    emissive: 0xff2010,
    emissiveIntensity: 0,
  }),
};

// Shared across clones (including the player) and both lens states. No
// shader recompilation, extra texture lookup or per-frame random seed.
const roadFilm = { value: 0 };
function bindFilm(shader) {
  shader.uniforms.roadFilm = roadFilm;
  shader.fragmentShader = 'uniform float roadFilm;\n' + shader.fragmentShader;
}

// Local coordinates follow the car across all instances and LODs.
carMaterials.paint.onBeforeCompile = (shader) => {
  bindFilm(shader);
  shader.vertexShader =
    'attribute vec3 doorJoints; varying vec3 vJoints; varying vec3 panelPos;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n panelPos=position; vJoints=doorJoints;'
    );
  shader.fragmentShader =
    'varying vec3 vJoints; varying vec3 panelPos;\n' +
    shader.fragmentShader
      .replace(
        '#include <roughnessmap_fragment>',
        `
    #include <roughnessmap_fragment>
    // Integrate a narrow joint across each pixel instead of sampling a
    // subpixel dark triangle that flickers as the car moves.
    float pixel = max(.001,fwidth(vJoints.x));
    vec3 dist = abs(vJoints);
    float nearest = min(dist.x,min(dist.y,dist.z));
    float seam = clamp((.008+.5*pixel-nearest)/pixel,0.,min(1.,.016/pixel));
    seam*=1.-smoothstep(23.,42.,length(vViewPosition));
    float wash=sin(33.*panelPos.x+5.*sin(panelPos.x*11.)+panelPos.y*4.);
    float sill=1.-smoothstep(.21,.61,panelPos.y+.035*wash);
    // Accumulated dust darkens the rocker panel more than the upper
    // door. Filter the metallic flake grain before it becomes subpixel.
    vec3 freq=panelPos*495.;
    float sparkle=sin(freq.y+sin(freq.x*1.38))*sin(freq.x+freq.z);
    float flake=sparkle*(1.-smoothstep(.36,2.,length(fwidth(freq))));
    // Use the base paint as a stable variation key. Packed instance IDs
    // change when a vehicle enters another LOD or leaves the frustum.
    float wear=fract(dot(diffuseColor.rgb,vec3(3.41,6.34,9.77)));
    float closePanel=1.-smoothstep(13.,34.,length(vViewPosition));
    float band=panelPos.x*13.+abs(panelPos.z)*9.+wear*12.;
    float run=sin(band+2.4*sin(3.7*band)+panelPos.y*1.6);
    float streak=run*run*run*(1.-smoothstep(.11,.7,fwidth(band)));
    float spray=sill*(.13+.106*wear+.05*wash+.046*streak*closePanel);
    float film=roadFilm*(.69+.19*streak*closePanel+.10*smoothstep(.48,.91,abs(panelPos.z)));
    float scuff=(1.-smoothstep(.002,.008,abs(panelPos.y-.377-.005*sin(band))))
      *(1.-smoothstep(.002,.012,fwidth(panelPos.y)))*smoothstep(.3,.91,run)*wear;
    float contour=1.-smoothstep(.0,.045,abs(panelPos.y-.54));
    diffuseColor.rgb*=1.+.026*flake-.062*contour*sill;
    // Darken the metallic base coat at grazing incidence.
    float side=1.-clamp(abs(dot(normalize(vNormal),normalize(vViewPosition))),0.,1.);
    // At the belt the panel turns in under the glazing. Retain a
    // gradual value change on bright fleet colours between stamped folds.
    float pearl=smoothstep(.32,.86,dot(diffuseColor.rgb,vec3(.21,.72,.07)));
    float bodyRoll=smoothstep(.36,.92,panelPos.y);
    diffuseColor.rgb *= (1.-.16*side*side)*(1.-pearl*(.15-.095*bodyRoll));
    roughnessFactor+=.035*pearl*(1.-bodyRoll);

    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.19,.155,.115),spray*(1.-.45*film));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.39,.38,.35),.42*scuff);
    diffuseColor.rgb*=1.-film*(.044+.17*sill);
    diffuseColor.rgb*=1.-.86*seam;
    roughnessFactor=clamp(roughnessFactor+spray*1.48+.31*seam+.035*flake
       +.14*scuff-.118*film+.04*wear,.105,.94);
  `
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `
    #include <metalnessmap_fragment>
    metalnessFactor=clamp(.47-.59*spray-.21*seam+.052*side,.10,.53);
  `
      )
      .replace(
        '#include <clearcoat_normal_fragment_maps>',
        `
    #include <clearcoat_normal_fragment_maps>
    #ifdef USE_CLEARCOAT
      // Softly roll the clear coat into the pressed belt line on side
      // panels only. Keep the seam in vehicle space during cornering.
      float doorSide=smoothstep(.60,.79,abs(panelPos.z))*(1.-smoothstep(2.,6.,nearest));
      float shoulder=(panelPos.y-.785)*11.;
      float roll=shoulder*exp(-shoulder*shoulder)*doorSide;
      float resolvedPanel=1.-smoothstep(.025,.11,fwidth(panelPos.y));
      clearcoatNormal=normalize(clearcoatNormal+viewMatrix[1].xyz*.38*roll*resolvedPanel);
    #endif
  `
      )
      .replace(
        '#include <lights_physical_fragment>',
        `
    #include <lights_physical_fragment>
    #ifdef USE_CLEARCOAT
      material.clearcoatRoughness = clamp(material.clearcoatRoughness+.29*spray+.35*seam+.035*wear-.083*film,.046,1.);
    #endif
  `
      );
};
// Local Y follows the suspension. The model tint encodes the glass
// height, while the mirror faces keep their original neutral coating.
carMaterials.glass.onBeforeCompile = (shader) => {
  bindFilm(shader);
  shader.vertexShader =
    'varying vec2 paneBand;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n paneBand=vec2(position.y,-normal.x);'
    );
  shader.fragmentShader =
    'varying vec2 paneBand;\n' +
    shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      #ifdef USE_COLOR
        float windshield=smoothstep(.04,.14,1.-vColor.r);
        float topTint=windshield*(1.-smoothstep(.48,.66,vColor.r));
        diffuseColor.rgb*=mix(vec3(1.),vec3(.40,.61,.63),topTint);
        float pitch=paneBand.x/.039;
        float px=max(.001,fwidth(pitch));
        float trace=(1.-smoothstep(.025,.06+px*.5,abs(fract(pitch)-.5)))
                  *(1.-smoothstep(.10,.43,px))*smoothstep(.45,.80,paneBand.y)*windshield;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.14,.073,.044),.49*trace);
        // The ceramic band at the top of the backlight interrupts
        // sky reflections. Colour encodes height independently per model.
        float upperSeal=(1.-smoothstep(.49,.535,vColor.r))*smoothstep(.49,.80,paneBand.y);
        diffuseColor.rgb*=1.-.68*upperSeal;
        float edge=1.-clamp(abs(dot(normalize(vNormal),normalize(vViewPosition))),0.,1.);
        diffuseColor.rgb+=vec3(.018,.039,.052)*edge*edge*windshield;
        roughnessFactor+=.14*trace+.035*topTint+.24*upperSeal-.052*roadFilm*windshield;
      #endif
    `
    );
};
// Vertex colours distinguish polished trim and cast alloy from rubber.
// The chassis, low LODs, bus and fallback meshes share this material.
carMaterials.body.defaultAttributeValues = { rubberCoord: [0, 0, 0] };
carMaterials.body.onBeforeCompile = (shader) => {
  bindFilm(shader);
  shader.vertexShader =
    'attribute vec3 rubberCoord; varying vec3 vRubber;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRubber=rubberCoord;');
  shader.fragmentShader = 'varying vec3 vRubber;\n' + shader.fragmentShader;
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <roughnessmap_fragment>',
      `
    #include <roughnessmap_fragment>
    // Colored body panels on the bus should not take the chrome finish.
    float neutral=1.-smoothstep(.046,.19,max(abs(diffuseColor.r-diffuseColor.g),
                                             abs(diffuseColor.g-diffuseColor.b)));
    float alloy=smoothstep(.12,.45,diffuseColor.g)*neutral;
    float chrome=smoothstep(.44,.66,diffuseColor.g)*alloy;
    roughnessFactor=mix(.72,.29,alloy)-.14*chrome-.094*roadFilm;
    float radius=length(vRubber.xy);
    vec2 widthPx=fwidth(vRubber.xy);
    if(radius>.5 && length(vViewPosition)<18.) {
      float angle=atan(vRubber.y,vRubber.x);
      float shoulder=abs(vRubber.z);
      float resolved=1.-smoothstep(.026,.115,length(widthPx));
      float zigzag=angle*52.+5.8*shoulder+.68*sin(104.*angle);
      float tread=1.-smoothstep(.18,.48,abs(sin(zigzag*.5)));
      float rib=smoothstep(.77,.86,radius)*(1.-smoothstep(.89,.925,radius));
      float bead=1.-smoothstep(.006,.022,abs(radius-.79));
      float block=tread*smoothstep(.91,.98,radius);
      float finish=resolved*(.23*bead+.17*rib-.56*block);
      diffuseColor.rgb*=1.+finish;
      diffuseColor.rgb*=1.-roadFilm*(.11+.13*block);
      roughnessFactor=clamp(.81-finish*.34-roadFilm*(.20+.11*shoulder),.35,.98);
    }
  `
    )
    .replace(
      '#include <metalnessmap_fragment>',
      `
    #include <metalnessmap_fragment>
    metalnessFactor=mix(.03,.72,alloy)+.18*chrome;
  `
    );
};

// Moulded reflector prisms follow the lamp in model space. Keep the
// bright running strip and darker housing separate at night.
function lensFinish(shader) {
  bindFilm(shader);
  shader.vertexShader =
    'varying vec3 lensPosition;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n lensPosition=position;'
    );
  shader.fragmentShader =
    'varying vec3 lensPosition;\n' +
    shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `
      #include <roughnessmap_fragment>
      vec2 prism=vec2(lensPosition.z+abs(lensPosition.x),lensPosition.y)*vec2(115.,85.);
      float detail=1.-smoothstep(.28,1.2,length(fwidth(prism)));
      float textureGain=cos(prism.x*6.283)*cos(prism.y*6.283)*detail;
      float lensCos=clamp(abs(dot(normalize(vNormal),normalize(vViewPosition))),0.,1.);
      float lensEdge=pow(1.-lensCos,3.);
      // Vertical flutes refract a broader highlight behind the fine prisms.
      float flute=lensPosition.z*41.;
      float lobe=sin(flute*6.283+2.7*lensCos)*(1.-smoothstep(.14,.5,fwidth(flute)));
      float reflector=smoothstep(.065,.38,diffuseColor.r);
      diffuseColor.rgb*=.93+.24*reflector*lobe;
      totalEmissiveRadiance*=.91+.22*reflector*lobe;
      diffuseColor.rgb*=1.+.28*textureGain;
      diffuseColor.rgb+=vec3(.085,.105,.122)*lensEdge;
      float lip=smoothstep(.19,.87,lensEdge);
      diffuseColor.rgb+=vec3(.075,.080,.086)*lip*reflector;
      roughnessFactor=.216+.058*textureGain-.059*roadFilm-.046*lip;
      totalEmissiveRadiance*=.31+.69*smoothstep(.05,.85,diffuseColor.r)+.11*textureGain;
    `
    );
}
// Parked cars share two non-emissive lens materials even after sunset.
const parkedLenses = { front: carMaterials.front.clone(), rear: carMaterials.rear.clone() };

for (const lenses of [parkedLenses, carMaterials]) {
  lenses.front.onBeforeCompile = lensFinish;
  lenses.rear.onBeforeCompile = lensFinish;
}

export function setCarLightsNight(f, rain = 0) {
  roadFilm.value = rain;
  carMaterials.front.emissiveIntensity = 1.2 * f;
  carMaterials.rear.emissiveIntensity = 0.8 * f;
}

// A fleet of instanced cars of one model: setPose(i, x, y, z, heading[, pitch]) in local coordinates.
export class CarFleet {
  constructor(model, count, { colors = null, parked = false } = {}) {
    this.meshes = [];
    this.count = count;
    for (const k of PART_KEYS) {
      if (!model[k]) continue;
      const geometry = k === 'plate' ? model[k].clone() : model[k];
      if (k === 'plate')
        geometry.setAttribute(
          'plateIndex',
          new THREE.InstancedBufferAttribute(
            Float32Array.from({ length: count }, (_, i) => 1 + ((i * 23 + count) % 127)),
            1
          )
        );
      const m = new THREE.InstancedMesh(geometry, (parked && parkedLenses[k]) || carMaterials[k], count);
      m.name = 'vehicle-' + k;
      m.castShadow = ['paint', 'glass', 'body'].includes(k);
      m.receiveShadow = k !== 'contact';
      if (k === 'contact') m.userData.noAO = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      if (k === 'paint') this.paint = m;
      this.meshes.push(m);
    }
    if (this.paint && colors) colors.forEach((c, i) => this.paint.setColorAt(i, new THREE.Color(c)));
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler(0, 0, 0, 'YZX');
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
  }

  setPose(i, x, y, z, heading, pitch = 0, roll = 0) {
    this._p.set(x, z, -y);
    this._e.set(roll, heading, pitch);
    this._q.setFromEuler(this._e);
    this._m.compose(this._p, this._q, this._s);
    for (const m of this.meshes) m.setMatrixAt(i, this._m);
    return this._m; // Shared until the next placement.
  }

  commit() {
    for (const m of this.meshes) m.instanceMatrix.needsUpdate = true;
  }
}

// Moving cars cannot share the static culler's snapshot. Pack visible LODs
// from their live poses and preserve colour and plate by original slot.
export class MovingFleet {
  constructor(model, colors) {
    this.axles = model.axles;
    if (model.running) this.wheels = new RollingWheels(model, carMaterials.body, colors.length);
    this.colors = colors.map((c) => new THREE.Color(c));
    this.batches = [model, model.far].filter(Boolean).map((geometry) => {
      const parts = geometry.running ? { ...geometry, body: geometry.running.chassis } : geometry;
      const fleet = new CarFleet(parts, colors.length, { colors });
      const plate = fleet.meshes.find((m) => m.name === 'vehicle-plate')?.geometry.attributes.plateIndex;
      return { fleet, plate, used: 0 };
    });
    this.meshes = this.batches.flatMap((b) => b.fleet.meshes);
    if (this.wheels) this.meshes.push(this.wheels.mesh);
    this.tiles = this.batches[0].plate?.array.slice();
    this.distant = new Uint8Array(colors.length);
  }

  setPose(id, x, y, z, heading, eye, pitch, roll, distance = 0, steering = 0) {
    const far =
      eye &&
      this.batches.length > 1 &&
      (x - eye.x) ** 2 + (y + eye.z) ** 2 + (z - eye.y) ** 2 > (this.distant[id] ? 48 : 55) ** 2;
    this.distant[id] = far ? 1 : 0;
    const batch = this.batches[this.distant[id]];
    const i = batch.used++;
    const pose = batch.fleet.setPose(i, x, y, z, heading, pitch, roll);
    if (!far) this.wheels?.place(i, distance, steering, pose);
    batch.fleet.paint?.setColorAt(i, this.colors[id]);
    if (batch.plate) batch.plate.setX(i, this.tiles[id]);
  }

  commit() {
    this.wheels?.commit(this.batches[0].used);
    for (const batch of this.batches) {
      const { fleet, plate, used } = batch;
      for (const mesh of fleet.meshes) mesh.count = used;
      if (used) {
        if (plate) plate.needsUpdate = true;
        if (fleet.paint) fleet.paint.instanceColor.needsUpdate = true;
        fleet.commit();
      }
      batch.used = 0;
    }
  }
}
