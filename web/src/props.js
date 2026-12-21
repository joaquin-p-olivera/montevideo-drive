import { containerGeometry } from './street-container.js';
import { vehicleBody } from './vehicle-contact.mjs';
import { wheelPose } from './wheel-contact.js';
import { animateCrown } from './canopy.js';
import { orientParked, blocksBusStop } from './street-rules.js';
// Instanced street props: trees, street lamps (+ night light pools), parked cars, containers, bus stops (busstops.js).
import { clearVerdiApproach } from './road-signs.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toThree } from './world.js';
import { buildBusStops } from './busstops.js';
import { CAR_COLORS as MODEL_COLORS, CAR_MODELS, CarFleet, setCarLightsNight } from './cars.js';

const UP = new THREE.Vector3(0, 1, 0);

function noise3(x, y, z) {
  return Math.sin(x * 2.1 + y * 1.3) * Math.cos(y * 1.7 - z * 2.3) * Math.sin(z * 1.9 + x * 0.7);
}

// One reusable spray of leaves. Fine stems connect the outer leaves rather
// than leaving a solid disc in the centre of every foliage card.
function leafTexture(shape) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  let seed = 9;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  ctx.translate(256,256);
  for (let i=0; i<22; i++) {
    ctx.save();
    ctx.rotate(i*2.39996);
    const length = 125+rnd()*103, bend = (rnd()-.5)*85;
    ctx.strokeStyle='#847451';
    ctx.lineWidth=3;
    ctx.beginPath(); ctx.moveTo(0,0); ctx.quadraticCurveTo(length*.5,0,length,bend); ctx.stroke();
    const compound=shape==='spreading';
    for (let j=0; j<(compound?44:30); j++) {
      const f = .12+.88*Math.sqrt(rnd());
      const g = Math.floor(160+95*rnd());
      ctx.save();
      ctx.translate(f*length, f*f*bend+(rnd()-.5)*51);
      ctx.rotate((j%2 ? -1 : 1)*(.32+rnd()*1.3));
      ctx.scale(.5+.6*rnd(),(.55+.55*rnd())*(compound?.66:shape==='column'?1.12:1));
      const blade=ctx.createLinearGradient(0,-9,0,9);
      for (const [offset,v] of [[0,.63],[.48,.88],[.54,1],[1,.79]]) {
        blade.addColorStop(offset,'rgb('+Math.round(g*v)+','+Math.round(g*v)+','+Math.round(g*v*.81)+')');
      }
      ctx.fillStyle=blade;
      ctx.beginPath(); ctx.moveTo(-8,0);
      if (shape==='column') {
        for(const [u,v] of [[-6,-10],[1,-8],[5,-14],[8,-6],[22,0],[8,6],[5,14],[1,8],[-6,10]]) ctx.lineTo(u,v);
      } else {
        ctx.quadraticCurveTo(6,-16,24,0);
        ctx.quadraticCurveTo(6,15,-8,0);
      }
      ctx.fill();
      ctx.strokeStyle='rgba(255,255,213,.36)'; ctx.lineWidth=1.3;
      ctx.beginPath(); ctx.moveTo(-7,0); ctx.lineTo(18,0); ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Keep all five structural forks in the silhouette at the 85 m handoff.
const farSprays=40;
export function crownGeometry(near,shape) {
  let seed = 17;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const cards = [];
  for (let i=0; i<(near?96:farSprays); i++) {
    // Clusters at the ends of the primary limbs. Bend the planes and use a
    // radial lighting normal so adjacent cards read as one continuous mass.
    // Follow the five forks of trunkGeometry. Keep one inner spray per
    // group, with the others reaching toward the lateral and terminal tips.
    const arm=i%5, a=arm*2.4+(i%3===0?-.42:.22);
    const spread=i%4===0?.28:.64;
    const dir = new THREE.Vector3(Math.cos(a)*spread+rnd()-.5,
      rnd()*1.43-.83+.062*arm,Math.sin(a)*spread+rnd()-.5).normalize();
    // Anchor sprays to the same primary limbs in both LODs. Unequal
    // extension and small gaps between limbs break the circular outline.
    const crownRadius = .42+.49*Math.cbrt(rnd());
    // Taller central leaders on columnar trees, with lower, looser
    // outer sprays on broad crowns. Use the same branches in both LODs.
    const droop = shape==='spreading' ? .14 : shape==='round' ? .085 : 0;
    const reach = .87 + .16*Math.sin(2.1*a+.57);
    const center = dir.clone().multiplyScalar(crownRadius*reach);
    center.y+=.09*Math.sin(arm*4.1+.2)-droop*(center.x**2+center.z**2);
    if(shape==='column') center.y+=.1*(1-spread);
    if(shape==='spreading'){
      center.y=.74*center.y+.1-.18*(center.x**2+center.z**2);
    } else if(shape==='column'){
      center.x*=.78; center.z*=.78;
    } else if(shape==='spire'){
      const taper=.57-.44*center.y;
      center.x*=taper; center.z*=taper;
    }
    // Reserve negative space between the five forks, especially in the
    // broad spreading crowns. Keep the same initial sprays in both LODs.
    const axis=arm*2.4;
    // Gather the outer clusters into uneven fans, leaving the core
    // intact. Seed and placement must agree across the LOD boundary.
    const fan = shape==='spire' ? .12 : .15+.23*THREE.MathUtils.smoothstep(crownRadius,.47,.91);
    const lateral=fan*(center.z*Math.cos(axis)-center.x*Math.sin(axis));
    center.x+=lateral*Math.sin(axis);
    center.z-=lateral*Math.cos(axis);
    if(shape!=='spire') {
      center.y+=.095*Math.cos(3.77*arm+.2)*spread;
      center.x+=.074*spread*Math.cos(axis);
      center.z+=.074*spread*Math.sin(axis);
    }
    // Low secondary limbs hang below the main forks. Keep the centre
    // clear of the trunk, with the same placement in both meshes.
    if(i%7===1) {
      center.y=-.55-.13*Math.sin(arm*2.4);
      center.x*=.84;
      center.z*=.84;
    }
    // Preserve the supporting limb and its seed across LODs. A narrow
    // spray on an exposed fork leaves gaps for the sky between branches.
    const rim=THREE.MathUtils.smoothstep(center.length(),.49,.91);
    const slender=shape==='spreading' ? .30 : shape==='spire' ? .08 : .21;
    const size = (1-rim*slender)*(.36+.36*rnd())*(shape==='spire'?.74:1)*(near ? (i<farSprays?1.045:.92) : 1.14);
    // The 40 silhouette clusters keep the folded ridges. Fill gaps with
    // single planes in the near LOD, preserving the same seed and alpha area.
    const folded=near && i<farSprays;
    const g = new THREE.PlaneGeometry(size,size*(1+.09*Math.sin(arm*3.51+i)),folded?2:1,1);
    const p = g.attributes.position, n = g.attributes.normal;
    if (folded) {
      // Curve the blade in opposite directions at the stem and tip.
      p.setZ(1,(.115+.068*rim)*size);
      p.setZ(4,.052*size);
    }
    // Face foliage away from the core with random variation. A flatter
    // inward-facing card previously cut a stripe across the crown.
    const face=new THREE.Vector3(rnd()-.5,rnd()-.5,rnd()-.5).addScaledVector(dir,.45);
    g.lookAt(face);
    g.translate(center.x,center.y,center.z);
    const col = [], clusters=[];
    for (let j=0; j<p.count; j++) {
      clusters.push(center.x,center.y,center.z,arm);
      const v = new THREE.Vector3().fromBufferAttribute(p,j).normalize();
      const edge=Math.min(1,1/Math.max(.01,Math.hypot(p.getX(j),p.getZ(j))));
      p.setXYZ(j,p.getX(j)*edge,Math.max(-1,Math.min(1,p.getY(j))),p.getZ(j)*edge);
      // Blend card orientation into the crown normal to separate clusters
      // without introducing a sharp lighting seam down each folded card.
      // A sun-facing fringe and darker stem on each spray give volume
      // inside a crown even when sampled from the unlit side.
      const fringe = new THREE.Vector3().fromBufferAttribute(p,j).sub(center).normalize();
      v.addScaledVector(dir,.46).addScaledVector(fringe,.32).normalize();
      n.setXYZ(j,v.x,v.y,v.z);
      const open = THREE.MathUtils.smoothstep(center.length(),.22,.84);
      const exposed=THREE.MathUtils.smoothstep(fringe.dot(dir),-.82,.82);
      const light = (.57+.64*THREE.MathUtils.smoothstep(p.getY(j),-1,.86))*
        (.56+.66*open)*(.68+.57*exposed);
      const sunTip=THREE.MathUtils.smoothstep(p.getY(j),.1,1);
      // Newer tip growth collects at the end of each limb. Vary hue
      // coherently by branch, avoiding a uniform halo around the crown.
      const tip=THREE.MathUtils.smoothstep(center.length(),.53,.98);
      const hue=.91+.13*Math.sin(i*78.2)+.12*Math.sin(arm*4.37)+.13*tip;
      col.push(light*(hue+.105*sunTip),light*(.87+.12*sunTip+.14*tip),light*(1.18-.17*sunTip-.12*tip));
    }
    g.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
    g.setAttribute('spray',new THREE.Float32BufferAttribute(clusters,4));
    cards.push(g);
  }
  return mergeGeometries(cards);
}

function trunkGeometry(near,terminal=false) {
  // Height and girth are scaled independently by the survey instances.
  const parts = [];
  const branch=(a,b,r0,r1,sides)=>{
    const axis=b.clone().sub(a);
    const g=new THREE.CylinderGeometry(r1,r0,axis.length(),sides,sides===10?2:1,true);
    // Metre-scale mapping independent of the different vertical and
    // horizontal instance scales. Continue the trunk UV at the root flare.
    const uv=g.attributes.uv;
    const length=Math.hypot(axis.x*2.2,axis.y*10,axis.z*2.2);
    for(let i=0;i<uv.count;i++) {
      uv.setY(i,(a.y*10+uv.getY(i)*(sides===10?axis.y*10:length))/1.4);
    }
    if (sides === 10) {
      // Shear the two trunk sections so the rings meet in one horizontal
      // plane. Rotating each cylinder independently exposed a wedge of sky.
      const p = g.attributes.position;
      for (let i=0; i<p.count; i++) {
        // Root buttresses die out at the shared ring. The upper stem
        // bends between its two fixed end points, below the five forks.
        const f = .5-Math.floor(i/(sides+1))*.5;
        const a0 = (i%(sides+1))*2*Math.PI/sides;
        const flute=a.y===0 ? 1+(.5-f)*(.13+.23*Math.cos(5*a0+.3)) : 1;
        const bow=a.y>0 && f===0 ? .019 : 0;
        p.setXYZ(i,p.getX(i)*flute+axis.x*f+bow,axis.y*f,p.getZ(i)*flute+axis.z*f-bow*.48);
      }
      g.computeVertexNormals();
    } else g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP,axis.normalize()));
    const mid=a.clone().lerp(b,.5);
    parts.push(g.translate(mid.x,mid.y,mid.z));
  };
  const root=new THREE.Vector3(), base=new THREE.Vector3(.014,.065,0);
  const fork=new THREE.Vector3(-.035,.48,.028);
  if (near) {
    branch(root,base,.105,.067,10);
    branch(base,fork,.067,.049,10);
  } else branch(root,fork,.07,.049,6);
  for(let i=0;i<5;i++){
    const a=i*2.4;
    const point=(d,h,offset=0)=>new THREE.Vector3(d*Math.cos(a+offset),h,d*Math.sin(a+offset));
    const elbow=point(.26,.61+i*.032);
    if (!near) {
      branch(fork,point(.56,.76+i*.033,.22),.04,.009,4);
      continue;
    }
    branch(fork,elbow,.042,.028,7);
    // A branch changes direction at the fork. Overlap the two tapered
    // sections at the joint so low viewpoints cannot see through the bend.
    const tip=point(.69,.76+i*.033,.22);
    const split=point(.54,.697+i*.032,.12+.125*Math.sin(i*2.4));
    branch(elbow,split.clone().lerp(tip,.045),.029,.018,5);
    branch(split.clone().lerp(elbow,.045),tip,.019,.009,4);
    branch(split,point(.74,.84+i*.03,-.08),.014,.003,4);
    branch(split,point(.62,.93+i*.017,.46),.011,.0025,4);
    const lateral=point(.49,.82+i*.026,-.42);
    branch(elbow,lateral,.022,.006,4);
    const low=point(.58,.68+i*.029,-.32);
    branch(elbow,low,.018,.006,4);
    branch(low,point(.74,.71+i*.031,-.54),.006,.0018,3);
    branch(low,point(.7,.665+i*.031,-.17),.005,.0016,3);
    if(terminal) {
      // Continue the outer limbs through a dogleg into the gaps below
      // the crown. Both growth directions share an actual wood junction.
      const knot=point(.68,.735+i*.028,-.35+.09*Math.sin(i*5));
      const twig=point(.83,.815+i*.024,-.28);
      branch(low,knot,.008,.005,4);
      branch(knot,twig,.005,.002,3);
      branch(knot,point(.8,.75+i*.033,-.48),.004,.0012,3);
      branch(twig,point(.91,.84+i*.027,-.41),.002,.0008,3);
    }
    // Fork secondary limbs into finer twigs, anchored at the branch ends.
    for(const sign of [-1,1]){
      branch(tip,point(.84,.8+i*.033,.22+sign*.23),.009,.0018,3);
      branch(lateral,point(.71,.8+i*.035,-.42+sign*.33),.006,.0014,3);
    }
  }
  return mergeGeometries(parts);
}

function barkMaterial(scan) {
  if (scan) return new THREE.MeshStandardMaterial({
    ...scan, color:0xe1d6c8, normalScale:new THREE.Vector2(.85,.85),
    roughness:.94, aoMapIntensity:.63
  });
  // Vertical, irregular fissures at two scales. Fade before they alias.
  const mat=new THREE.MeshStandardMaterial({color:0x645444,roughness:.96});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 barkUV;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n barkUV=uv;');
    shader.fragmentShader='varying vec2 barkUV;\n'+shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      float phase = barkUV.x*6.2831853;
      float grain = phase*27.+sin(phase*9.+barkUV.y*12.)+.6*sin(phase*17.+barkUV.y*49.);
      float relief = sin(grain)+.38*sin(2.7*grain);
      float visibleGrain = 1.-smoothstep(.2,3.,fwidth(grain));
      float ridge=abs(sin(phase*5.+sin(barkUV.y*11.)));
      float barkPatch=sin(phase*3.+barkUV.y*17.+sin(grain*.21))+.52*sin(phase*11.-barkUV.y*38.);
      float flakes=smoothstep(.5,1.24,barkPatch);
      diffuseColor.rgb*=mix(vec3(.95,.98,1.),vec3(1.58,1.62,1.5),flakes);
      diffuseColor.rgb *= .89 + .14*sin(phase*7.+barkUV.y*5.) + visibleGrain*.19*relief;
      diffuseColor.rgb *= mix(vec3(.6,.55,.46),vec3(1.14,1.09,1.04),smoothstep(.07,.52,ridge));
    `);
  };
  return mat;
}

// Street trees as surveyed are too dense and their crowns hang to head height, closing the street
// for driving and walking. Keep the bigger tree of any pair closer than MIN_SPACING, cap the crown
// spread and lift every crown above a clearance (taller for big trees, like pruned street trees).
const MIN_SPACING = 6.0, MAX_SPREAD = 4.6;
export function pruneTrees(trees, signals = []) {
  const order = trees.map((t, i) => i).sort((a, b) => trees[b][3] * trees[b][4] - trees[a][3] * trees[a][4]);
  const cell = MIN_SPACING, grid = new Map(), kept = [];
  const key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  for (const i of order) {
    const [x, y] = trees[i];
    let clear = true;
    for (let dx = -1; dx <= 1 && clear; dx++) for (let dy = -1; dy <= 1 && clear; dy++) {
      for (const j of grid.get(`${Math.floor(x / cell) + dx},${Math.floor(y / cell) + dy}`) || [])
        if (Math.hypot(trees[j][0] - x, trees[j][1] - y) < MIN_SPACING) { clear = false; break; }
    }
    if (!clear) continue;
    const k = key(x, y);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
    kept.push(i);
  }
  kept.sort((a, b) => a - b);
  return kept.map((i) => {
    const [x, y, z, h0, r0, kind] = trees[i];
    let clearance = h0 > 12 ? 4.4 : 3.4;
    // Prune only crowns intersecting the approach sightline. Keep surveyed
    // trunk positions and avoid stretching shorter trees to mast height.
    for (const l of signals) {
      const dx=x-l.hx, dy=y-l.hy;
      if (Math.abs(dx)>24 || Math.abs(dy)>24) continue;
      const c=Math.cos(l.heading), s=Math.sin(l.heading);
      const along=dx*c+dy*s;
      if (along < -r0 || along > 16 || Math.abs(dx*s-dy*c)>Math.min(MAX_SPREAD,r0)+.5) continue;
      clearance=Math.max(clearance,Math.min(h0-2.4,l.hz-z+1.1-.1*Math.max(0,along-5)));
    }
    const h = Math.max(h0, clearance + 2.4);
    const r = Math.min(r0, MAX_SPREAD, 0.5 * h);
    return [x, y, z, h, r, kind, clearance];
  });
}

export function treeShape(species) {
  if(species==='Ejemplar seco') return 'bare';
  if(['Tipa','Jacaranda','Paraiso','Parasol de la China','Ceibo rojo','Anacahuita'].includes(species)) return 'spreading';
  if(['Platano','Arce negundo','Arce blanco','Olmo procera'].includes(species)) return 'column';
  if(['Cipres calvo','Cipres piramidal'].includes(species)) return 'spire';
  return 'round';
}

function distant(source, geometry) {
  const far=new THREE.InstancedMesh(geometry,source.material,source.count);
  far.customDepthMaterial=source.customDepthMaterial;
  far.instanceMatrix.copy(source.instanceMatrix);
  far.instanceColor=source.instanceColor?.clone() ?? null;
  far.name=source.name;
  far.castShadow=far.receiveShadow=true;
  source.userData.instanceLOD={near:true,distance:85};
  far.userData.instanceLOD={near:false,distance:85};
  return far;
}

// Apply phenology only where the municipal species is known. Tree
// position, stem and pruning clearance remain common to every season.
const deciduous = new Set([
  'Fresno americano','Fresno europeo','Paraiso','Parasol de la China',
  'Arce negundo','Arce blanco','Olmo procera','Platano','Cipres calvo',
  'Tilo moltkei','Catalpa','Ciruelo rojo','Castaño',
]);
export function seasonalCrown(kind,season,x,y) {
  if (!deciduous.has(kind)) return neutralCrown;
  if (season==='winter') return null;
  const phase=.5+.5*Math.sin(x*1.137+y*.219);
  if (season==='spring') return [.81+.16*phase,1.26,1.19,.87];
  if (season==='autumn') {
    const amber=kind.startsWith('Fresno') || kind==='Cipres calvo';
    return [1-.16*phase,1.3+(amber?3:2)*phase,1-.26*phase,.84-.22*phase];
  }
  return neutralCrown;
}

export function buildTrees(trees, speciesColors,detail,season=new URLSearchParams(globalThis.location?.search).get('season')) {
  // Trunks share one geometry and two LOD batches across all species.
  const trunk=new THREE.InstancedMesh(trunkGeometry(true,detail?.terminal),barkMaterial(detail?.bark),trees.length);
  trunk.name='tree-trunks';
  trunk.castShadow=trunk.receiveShadow=true;
  const q=new THREE.Quaternion(), m=new THREE.Matrix4();
  const groups=new Map();
  for (const [i,tree] of trees.entries()) {
    const [x,y,z,h,r,kind]=tree;
    const girth=Math.min(.9+h*.13,r*1.1);
    q.setFromAxisAngle(UP,(x*2.399+y*.17)%(Math.PI*2));
    m.compose(toThree(x,y,z-.2),q,new THREE.Vector3(girth,h,girth));
    trunk.setMatrixAt(i,m);
    const shape=treeShape(kind);
    if(shape==='bare' || (season==='winter' && deciduous.has(kind))) continue;
    if(!groups.has(shape)) groups.set(shape,[]);
    groups.get(shape).push(tree);
  }
  const crowns=[...groups].flatMap(([shape,group])=>treeGroup(group,speciesColors,shape,detail?.foliage,season));
  return [trunk,distant(trunk,trunkGeometry(false)),...crowns];
}

// Vertical proportions and pigment multipliers for surveyed species.
// Preserve the measured top, horizontal radius and trunk clearance. LiDAR
// alone supplies no species, so keep its neutral crown and hue.
const crownsBySpecies=new Map([
  ['Tipa', [.86,1.07,1.02,.91]],
  ['Jacaranda', [.82,.91,1.07,1.12]],
  ['Paraiso', [.91,1.13,1.08,.95]],
  ['Parasol de la China', [.79,1.07,1.05,.89]],
  ['Fresno americano', [1.18,1.08,1.09,.93]],
  ['Fresno europeo', [1.12,.99,1.06,.96]],
  ['Arce negundo', [1.07,1.07,1.04,.94]],
  ['Arce blanco', [1.16,.96,1.04,1.1]],
  ['Olmo procera', [1.32,1.05,1.01,.91]],
  ['Anacahuita', [.82,.94,1.02,.97]],
  ['Ceibo rojo', [.85,.97,1.05,.96]],
  ['Palo borracho rosa', [.98,1.1,1.05,.89]],
  ['Catalpa', [.97,1.04,1.08,.91]],
  ['Tilo moltkei', [1.13,1.08,1.04,.88]],
  ['Rosa de la China', [1.17,.88,.94,.98]],
  ['Platano', [1.24,1.15,1.03,.89]],
  ['Laurel rosa', [1.08,.81,.9,1.07]],
  ['Cipres calvo', [1.5,.86,.96,1.1]],
  ['Cipres piramidal', [1.65,.82,.89,1.08]],
]);
const neutralCrown=[1,1,1,1];
export function crownProfile(kind) {
  return crownsBySpecies.get(kind) || neutralCrown;
}

// A height-independent pruning radius used to leave the lower forks
// bare on tall street trees. Keep the measured tip and signal clearance.
export function crownRadiusY(h,r,aspect,clearance) {
  const forkReach=THREE.MathUtils.smoothstep(h,8,18)*.31*h;
  return Math.max(.1,Math.min(Math.max(1.1,r*aspect,forkReach),h*.42,(h-clearance)/2));
}

function treeGroup(trees, speciesColors,shape,foliage,season) {
  const spray=foliage?.[shape==='spire'?'pine':shape==='column'?'oak':'ash'];
  const leafMat = new THREE.MeshStandardMaterial({ map: spray || leafTexture(shape), vertexColors: true, alphaTest: 0.34,
    side: THREE.DoubleSide, roughness: 0.9 });
  const crown = new THREE.InstancedMesh(crownGeometry(true,shape), leafMat, trees.length);
  animateCrown(crown);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  trees.forEach(([x, y, z, h, r, kind, clearance = 0], i) => {
    // vertical half-size: never lower the crown below the clearance
    const [aspect,red,green,blue]=crownProfile(kind);
    const [spread,sr,sg,sb]=seasonalCrown(kind,season,x,y);
    const rv=crownRadiusY(h,r,aspect,clearance)*spread;
    const rot = (x*2.399+y*.17) % (Math.PI * 2);
    q.setFromAxisAngle(UP, rot);
    const jitter = 1 + .115*Math.sin(x*2.53-y*.69);
    m.compose(toThree(x, y, z + h - rv), q, new THREE.Vector3(r * spread * jitter, rv, r * spread * (2 - jitter)));
    crown.setMatrixAt(i, m);
    const base = speciesColors[kind] || speciesColors.default;
    const v = 1 + .16*Math.sin(x*.783+y*2.63);
    // Mapillary: Buceo's street trees read dark olive (about 80,95,68 sRGB in the photos), not bright green
    c.setRGB(base[0] * v * 1.63, base[1] * v * 1.22, base[2] * v * 0.88);
    if (spray) {
      // The scans already carry pigment. Apply only a relative species tint.
      c.setRGB(1.04*base[0]/.12,.85*base[1]/.24,.68*base[2]/.07).multiplyScalar(v);
    }
    c.setRGB(c.r*red*sr,c.g*green*sg,c.b*blue*sb);
    crown.setColorAt(i, c);
  });
  crown.castShadow = true; crown.receiveShadow = true;
  crown.name = 'tree-crowns';
  return [crown,distant(crown,crownGeometry(false,shape))];
}

function lampArmDirection(ground, x, y) {
  // point the arm towards the nearest paved cell
  let best = 0, bestScore = -1;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    let score = 0;
    for (let d = 1.5; d <= 6; d += 1.5) score += ground.pavedAt(x + Math.cos(a) * d, y + Math.sin(a) * d) ? 1 : 0;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return best;
}

// Lamp heads (end of each arm) in local metres, shared with the baked night light map.
export function lampHeads(lamps, ground, arm = 1.8) {
  return lamps.map(([x, y, z]) => {
    const a = lampArmDirection(ground, x, y);
    return [x + Math.cos(a) * arm, y + Math.sin(a) * arm, z, a];
  });
}

export function buildLamps(lamps, ground) {
  const ARM = 1.8, POLE_H = 8.5;
  const poleGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.11, POLE_H, 8).translate(0, POLE_H / 2, 0),
    new THREE.BoxGeometry(ARM, 0.08, 0.08).translate(ARM / 2, POLE_H - 0.05, 0),
  ]);
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x55585c, roughness: 0.6, metalness: 0.4 }), lamps.length);
  // The light itself is baked into the night light map (lamplight.js); the heads only glow.
  const headMat = new THREE.MeshStandardMaterial({ color: 0x9fa3a6, roughness: 0.4, emissive: 0xffe0b8, emissiveIntensity: 0 });
  headMat.userData.noLampLight = true;
  const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.14, 0.32).translate(ARM, POLE_H - 0.12, 0), headMat, lamps.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  lampHeads(lamps, ground, ARM).forEach(([, , , a], i) => {
    const [x, y, z] = lamps[i];
    q.setFromAxisAngle(UP, a);
    m.compose(toThree(x, y, z), q, new THREE.Vector3(1, 1, 1));
    poles.setMatrixAt(i, m);
    heads.setMatrixAt(i, m);
  });
  poles.castShadow = true;
  return { meshes: [poles, heads], setNight(f) { headMat.emissiveIntensity = 3 * f; } };
}

export function carGeometries() {
  const extrude = (pts, depth, bevel) => {
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 })
      .translate(0, 0, -depth / 2);
  };
  const body = mergeGeometries([
    extrude([[-2.1, 0.3], [2.1, 0.3], [2.14, 0.68], [1.9, 0.86], [-1.95, 0.93], [-2.12, 0.82]], 1.62, 0.06),
    new THREE.BoxGeometry(1.45, 0.06, 1.42).translate(-0.42, 1.4, 0),
  ].map((g) => (g.index ? g.toNonIndexed() : g)));
  const glass = extrude([[1.02, 0.9], [0.36, 1.37], [-1.15, 1.39], [-1.78, 0.95]], 1.48, 0.03);
  const lamps = mergeGeometries([
    ...[0.55, -0.55].map((z) => new THREE.BoxGeometry(0.06, 0.12, 0.32).translate(2.13, 0.66, z)),
  ]);
  const tails = mergeGeometries([
    ...[0.6, -0.6].map((z) => new THREE.BoxGeometry(0.06, 0.12, 0.3).translate(-2.14, 0.78, z)),
  ]);
  const wheel = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14).rotateX(Math.PI / 2);
  const wheels = mergeGeometries([[1.32, 0.78], [1.32, -0.78], [-1.32, 0.78], [-1.32, -0.78]]
    .map(([x, z]) => wheel.clone().translate(x, 0.32, z)));
  return { body, glass, wheels, lamps, tails };
}

export const CAR_COLORS = [0xe9e9e6, 0xb4b7ba, 0x16181b, 0x4b4e53, 0x9e1b1b, 0x1d3f75, 0xc9b99a, 0x2f4a3a];

const carLampMat = new THREE.MeshStandardMaterial({ color: 0xdedede, emissive: 0xfff3dc, emissiveIntensity: 0, roughness: 0.2 });
const carTailMat = new THREE.MeshStandardMaterial({ color: 0x7a1010, emissive: 0xff2010, emissiveIntensity: 0, roughness: 0.3 });

function buildCars(cars) {
  const { body, glass, wheels, lamps, tails } = carGeometries();
  const bodyMesh = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.5 }), cars.length);
  const glassMesh = new THREE.InstancedMesh(glass, new THREE.MeshStandardMaterial({ color: 0x0b0e12, roughness: 0.05, metalness: 0.9 }), cars.length);
  const wheelMesh = new THREE.InstancedMesh(wheels, new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }), cars.length);
  const lampMesh = new THREE.InstancedMesh(lamps, carLampMat, cars.length);
  const tailMesh = new THREE.InstancedMesh(tails, carTailMat, cars.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  cars.forEach(([x, y, z, heading, colorIdx], i) => {
    q.setFromAxisAngle(UP, heading);
    m.compose(toThree(x, y, z), q, new THREE.Vector3(1, 1, 1));
    for (const mesh of [bodyMesh, glassMesh, wheelMesh, lampMesh, tailMesh]) mesh.setMatrixAt(i, m);
    bodyMesh.setColorAt(i, c.set(CAR_COLORS[colorIdx % CAR_COLORS.length]));
  });
  for (const mesh of [bodyMesh, glassMesh, wheelMesh]) { mesh.castShadow = true; mesh.receiveShadow = true; }
  return [bodyMesh, glassMesh, wheelMesh, lampMesh, tailMesh];
}

function buildBoxes(items, geo, mat) {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion();
  items.forEach(([x, y, z, heading], i) => {
    q.setFromAxisAngle(UP, heading);
    m.compose(toThree(x, y, z), q, new THREE.Vector3(1, 1, 1));
    mesh.setMatrixAt(i, m);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildParkedCars(cars, models, stops = [], ground, parked) {
  const allowed = c => clearVerdiApproach(c) && !blocksBusStop(c, stops);
  const names = CAR_MODELS.filter((n) => n !== 'taxi' && models[n]);
  if (!names.length) {
    const visible = cars.filter(allowed);
    for (const [x, y, , heading] of visible) parked?.push(vehicleBody(x, y, heading));
    return buildCars(visible);
  }
  const byModel = new Map(names.map((n) => [n, []]));
  cars.forEach((c, i) => {
    if (!allowed(c)) return;
    const name = names[(i * 7 + c[4]) % names.length];
    byModel.get(name).push(c);
    parked?.push(vehicleBody(c[0], c[1], c[3], name));
  });
  const meshes = [];
  for (const [name, list] of byModel) {
    if (!list.length) continue;
    const model = models[name];
    const colors = list.map(c => MODEL_COLORS[c[4] % MODEL_COLORS.length]);
    for (const level of model.far ? [model, model.far] : [model]) {
      const fleet = new CarFleet(level, list.length, { colors, parked: true });
      list.forEach(([x,y,z,heading],i)=>{
        const pose=ground ? wheelPose(ground,x,y,heading,model.axles) : {z};
        fleet.setPose(i,x,y,pose.z,heading,pose.pitch,pose.roll);
      });
      fleet.commit();
      for (const mesh of fleet.meshes) {
        mesh.frustumCulled = true;
        mesh.computeBoundingSphere();
        if (model.far) mesh.userData.instanceLOD = { near: level === model, distance: 48 };
        meshes.push(mesh);
      }
    }
  }
  return meshes;
}

export function buildContainers(items) {
  const container = buildBoxes(items, containerGeometry(),
    new THREE.MeshStandardMaterial({vertexColors:true, roughness:.64, metalness:.31}));
  container.name = 'street-containers';
  return [container, distant(container, containerGeometry(false))];
}

export function buildProps(props, ground, models = {}, signals = [], detail) {
  const lamps = buildLamps(props.lamps, ground);
  const stops = buildBusStops(props.stops);
  const parked = [];
  const meshes = [
    ...buildTrees(pruneTrees(props.trees, signals), props.species,detail),
    ...lamps.meshes,
    ...buildParkedCars(orientParked(props.cars,props.network || []), models, props.stops, ground, parked),
    ...buildContainers(props.containers),
    ...stops.meshes,
  ];
  console.info('[props] trees', props.trees.length, '(before pruning)', 'lamps', props.lamps.length, 'cars', props.cars.length);
  return { meshes, parked, setNight(f) { lamps.setNight(f); stops.setNight(f); carTailMat.emissiveIntensity = 0.6 * f; carLampMat.emissiveIntensity = 0.3 * f; setCarLightsNight(f); } };
}
