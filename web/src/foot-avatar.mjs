import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { stepRate } from './footsteps.mjs';

// Local metres: +X faces forward, +Y is up and +Z is the runner's right.
// All the small garment pieces on each joint share one vertex-coloured draw.
const ink = 0x152232, ocean = 0x156069, teal = 0x30958f, trim = 0xa0e3d3;
const shell = 0xe55938, seam = 0xa63524, light = 0xff7850, gold = 0xffba44;
const pants = 0x293850, crease = 0x202e43, ivory = 0xfff3da;
const skin = 0xb76b46, blush = 0x9a4b37, hair = 0x2b191b, curl = 0x482727;
const leg = 0.455, ankle = 0.09, tau = Math.PI*2;
const { sin, cos, min, max, abs, hypot } = Math;
const { lerp, smoothstep } = THREE.MathUtils;

function oval(x, y, z, a, b, c, n = 10) {
  return new THREE.SphereGeometry(1, n, Math.max(5, n/2)).scale(a,b,c).translate(x,y,z);
}
function block(x,y,z,a,b,c) {
  return new THREE.BoxGeometry(a,b,c).translate(x,y,z);
}
function piping(radius, ...points) {
  const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(path, points.length*2, radius, 5, false);
}

// Tailored sections from bottom to top: height, fore/aft and lateral radii,
// then optional centre offsets. Keep the normals continuous around the seam.
function loft(rings, n = 16) {
  const xyz = [], index = [];
  rings.forEach(([y, rx, rz, x = 0, z = 0], row) => {
    for (let i = 0; i < n; i++) {
      const a = tau*i/n;
      xyz.push(x + rx*cos(a), y, z + rz*sin(a));
      const j = row*n+i, k = row*n+(i+1)%n;
      if (row) index.push(j-n, j, k, j-n, k, k-n);
    }
  });
  const last = (rings.length-1)*n;
  for (let i = 1; i < n-1; i++) index.push(0,i,i+1, last,last+i+1,last+i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz,3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function part(parent, name, x, y, z, pieces) {
  const geometries = pieces.map(([hex, g]) => {
    const c = new THREE.Color(hex);
    const values = new Float32Array(g.attributes.position.count*3);
    for (let i = 0; i < values.length; i += 3) c.toArray(values,i);
    g.setAttribute('color',new THREE.BufferAttribute(values,3));
    g.deleteAttribute('uv');
    return g;
  });
  const mesh = new THREE.Mesh(mergeGeometries(geometries),parent.material ?? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .84 }));
  mesh.position.set(x,y,z);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function jacket(hips) {
  const pieces = [
    [shell, loft([[0,.122,.162],[.055,.137,.183],[.11,.126,.17],[.195,.114,.144],
      [.29,.122,.163],[.37,.139,.185,.012],[.445,.119,.207],[.495,.085,.18],[.535,.067,.078]])],
    [seam, loft([[.012,.13,.17],[.038,.134,.179],[.044,.136,.181]])],
    [light, loft([[.475,.106,.124],[.526,.103,.107,-.015],[.555,.093,.101,-.016]])],
    [ink, piping(.006,[.13,.025,0],[.117,.197,0],[.154,.37,0],[.111,.466,0],[.077,.55,0])],
    [gold, block(.099,.506,0,.012,.033,.012)],
    [skin, oval(0,.556,0,.062,.09,.065)],
    // Curved daypack, storm flap, bottom reinforcement and front pocket.
    [ink, loft([[.095,.033,.118,-.159],[.124,.065,.145,-.17],[.24,.064,.154,-.18],
      [.411,.068,.141,-.16],[.46,.038,.109,-.142],[.47,.015,.074,-.129]])],
    [ocean, loft([[.136,.034,.131,-.191],[.2,.05,.148,-.2],[.383,.05,.141,-.185],
      [.43,.03,.124,-.175],[.448,.014,.109,-.158]])],
    [teal, loft([[.325,.039,.142,-.204],[.39,.043,.144,-.19],[.446,.022,.12,-.166]])],
    [ink, oval(-.232,.216,0,.037,.083,.124,16)],
    [ocean, oval(-.238,.209,0,.036,.071,.119,16)],
    [trim, piping(.004,[-.257,.237,-.104],[-.273,.237,-.052],[-.277,.237,0],[-.273,.237,.052],[-.257,.237,.104])],
    [gold, block(-.261,.219,.098,.01,.035,.012)],
    // Sunrise over two waves, embroidered on the flap.
    [gold, oval(-.247,.374,0,.011,.029,.029,16)],
    [ink, block(-.253,.353,0,.011,.019,.068)],
    [ivory, piping(.004,[-.258,.358,-.042],[-.26,.362,-.013],[-.26,.354,.012],[-.258,.358,.042])],
    [trim, piping(.003,[-.258,.345,-.04],[-.26,.349,-.013],[-.26,.341,.012],[-.258,.345,.04])],
  ];
  for (const d of [-1,1]) {
    pieces.push(
      [ink, piping(.026,[-.18,.354,.105*d],[-.106,.484,.112*d],[0,.516,.123*d],
        [.102,.425,.119*d],[.107,.306,.108*d],[.06,.177,.133*d],[-.143,.151,.134*d])],
      [ocean, piping(.011,[.113,.44,.123*d],[.134,.365,.112*d],[.12,.295,.11*d])],
      [ink, block(-.231,.323,.089*d,.022,.102,.028)],
      [gold, block(-.245,.312,.089*d,.012,.021,.033)],
      [ink, block(-.252,.312,.089*d,.006,.009,.018)],
      [seam, piping(.005,[.092,.108,.127*d],[.105,.15,.088*d],[.11,.194,.055*d])],
    );
  }
  return part(hips,'windbreaker',0,0,0,pieces);
}

function portrait(torso) {
  const pieces = [
    [skin, loft([[0,.045,.043,.053],[.03,.074,.071,.032],[.09,.097,.091,.018],
      [.139,.104,.092,.01],[.188,.097,.09,.008],[.223,.062,.066]],20)],
    [skin, loft([[.07,.011,.015,.116],[.078,.017,.017,.116],[.123,.007,.01,.112]],10)],
    [blush, oval(.108,.044,0,.006,.007,.022)],
    [hair, oval(-.039,.14,0,.095,.126,.105,20)],
    [hair, oval(-.005,.198,0,.114,.078,.106,20)],
    [hair, oval(-.117,.217,0,.068,.06,.075,14)],
    [gold, oval(-.159,.213,0,.028,.045,.054)],
  ];
  for (const d of [-1,1]) {
    pieces.push(
      [skin, oval(.001,.092,d*.093,.019,.034,.015)],
      [gold, new THREE.TorusGeometry(.012,.003,5,12).translate(.01,.066,d*.105)],
      [hair, oval(.105,.109,d*.039,.006,.008,.014)],
      [ivory, oval(.11,.111,d*.037,.002,.002,.002,6)],
      [hair, piping(.004,[.111,.13,d*.022],[.104,.137,d*.044],[.087,.133,d*.063])],
      [hair, oval(.03,.168,d*.081,.056,.057,.025)],
      [curl, piping(.006,[.082,.199,d*.078],[.056,.157,d*.095],[.045,.103,d*.094],[.031,.079,d*.095])],
      [curl, piping(.008,[.067,.239,d*.059],[.015,.26,d*.055],[-.05,.251,d*.06],[-.12,.215,d*.046])],
    );
  }
  const head = part(torso,'head',.006,.548,0,pieces);
  const tail = part(head,'ponytail',-.166,.215,0,[
    [hair, loft([[-.181,.014,.019,-.046],[-.135,.041,.047,-.058],
      [-.07,.055,.062,-.052],[-.018,.046,.048,-.029],[.022,.022,.027,-.011]])],
    [curl, piping(.012,[-.013,.012,.015],[-.085,-.045,.02],[-.103,-.102,0],[-.082,-.159,-.015])],
    [curl, piping(.013,[-.018,.01,-.013],[-.056,-.051,-.055],[-.069,-.118,-.04],[-.042,-.179,-.02])],
  ]);
  return {head, tail};
}

function limbs(hips, torso, d) {
  const side = d > 0 ? 'right' : 'left';
  const thigh = part(hips, side+'-thigh', 0, 0, .092*d, [
    [pants, loft([[-.47,.061,.061],[-.399,.066,.064],[-.29,.075,.074,-.006],
      [-.108,.101,.092],[-.036,.102,.096],[.037,.091,.086]])],
    [crease, piping(.006,[0,-.049,.092*d],[-.005,-.218,.081*d],[0,-.398,.063*d])],
    [teal, piping(.006,[0,-.09,.093*d],[-.003,-.15,.089*d])],
  ]);
  const shin = part(thigh, side+'-calf', 0, -leg, 0, [
    [pants, oval(0,0,0,.064,.064,.062)],
    [pants, loft([[-.38,.047,.046,-.005],[-.35,.052,.052,-.005],[-.325,.051,.048,-.009],
      [-.17,.07,.066,-.019],[-.115,.074,.068,-.015],[-.028,.064,.063],[0,.059,.059]])],
    [crease, loft([[-.398,.047,.046,-.005],[-.37,.049,.049,-.005]])],
    [ivory, loft([[-.464,.043,.042],[-.39,.044,.042]])],
    [teal, loft([[-.423,.044,.043],[-.412,.044,.043]])],
  ]);
  const foot = part(shin, side+'-shoe', 0, -leg, 0, [
    ...[0,1,2,3,4].map(i => [crease, block(-.04+.047*i,-.09,0,.025,.003,.072)]),
    [ink, loft([[-.09,.133,.05,.052],[-.08,.146,.059,.059],[-.068,.148,.061,.061]])],
    [ivory, loft([[-.079,.146,.06,.061],[-.057,.15,.062,.062],[-.045,.142,.059,.06]])],
    [teal, loft([[-.05,.142,.059,.061],[-.025,.138,.061,.06],[.002,.094,.059,.021],[.031,.072,.054,-.006]])],
    [ocean, oval(-.055,-.013,0,.027,.042,.05)],
    [gold, block(-.083,.012,0,.009,.046,.022)],
    [ivory, piping(.008,[.108,-.039,.059*d],[.044,-.011,.061*d],[-.008,-.037,.06*d])],
    ...[0,1,2].map(i => [ivory, block(.07+.021*i,.013-.007*i,0,.008,.006,.076)]),
  ]);
  const upper = part(torso, side+'-sleeve', 0, .441, .209*d, [
    [shell, oval(0,0,0,.077,.079,.073)],
    [shell, loft([[-.303,.056,.056],[-.265,.062,.063],[-.254,.058,.058],
      [-.112,.071,.068],[-.046,.078,.072],[.014,.073,.068]])],
    [ink, loft([[-.141,.072,.07],[-.098,.074,.07]])],
    [ivory, loft([[-.122,.075,.071],[-.108,.075,.071]])],
    [light, piping(.005,[0,.064,.041*d],[0,.022,.072*d],[0,-.088,.071*d])],
  ]);
  const pieces = [
    [shell, oval(0,0,0,.06,.061,.056)],
    [shell, loft([[-.222,.043,.041],[-.202,.05,.048],[-.185,.046,.047],
      [-.096,.061,.056],[-.034,.062,.058],[0,.058,.056]])],
    [seam, loft([[-.237,.042,.04],[-.21,.045,.044]])],
    [skin, oval(0,-.249,0,.035,.044,.03)],
    [skin, oval(.004,-.302,0,.046,.06,.028)],
    [skin, oval(.043,-.302,-.016*d,.017,.037,.016)],
  ];
  for (let i=0;i<4;i++) pieces.push([skin, oval(.034-.02*i,-.354,-.007*d,.011,.041-.004*abs(i-1),.014,8)]);
  if (d < 0) pieces.push([ink, loft([[-.263,.039,.035],[-.24,.039,.035]])],
    [ink, block(0,-.25,-.038,.041,.043,.015)],[teal,block(0,-.25,-.046,.032,.034,.002)]);
  const lower = part(upper, side+'-forearm', 0, -.298, 0, pieces);
  return {d, thigh, shin, foot, upper, lower, x:0, lift:0, toe:0, swing:0};
}

// A vertex-alpha gradient needs no texture fetch, canvas or extra render pass.
function contactShadow() {
  const g = new THREE.CircleGeometry(1,24);
  const colors = new Float32Array(g.attributes.position.count*4);
  colors[3] = 1;
  g.setAttribute('color',new THREE.BufferAttribute(colors,4));
  g.rotateX(-Math.PI/2);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    transparent:true, vertexColors:true, depthWrite:false, polygonOffset:true, polygonOffsetFactor:-1,
  }));
  m.name = 'foot-contact';
  m.userData.noAO = true;
  return m;
}

// The supporting shoe moves backwards at ground speed; on recovery the
// heel folds up first, then the toe swings forward to the next contact.
function step(limb, cycle, duty, reach, run, move, flight, ascent) {
  const u = max(0,(cycle-duty)/(1-duty));
  const swing = sin(Math.PI*u);
  const x = cycle < duty ? 1 - 2*cycle/duty : -cos(Math.PI*u);
  const toe = swing * (-.35 - .78*run + .56*u);
  limb.x = lerp(reach*x, limb.d*(.135+.14*move), flight);
  limb.lift = lerp(swing*swing*(.115+.31*run)*move + max(0,-sin(toe))*.16,
    .035 + ascent*(limb.d > 0 ? .235 : .115), flight);
  limb.toe = lerp(toe*move, -.34*ascent, flight);
  limb.swing = lerp(cos(tau*(cycle+.25-duty*.5))*move, limb.d*.72, flight);
}

function articulate(limb, hipY, run, flight, breath) {
  const {thigh, shin, foot, upper, lower, d, swing} = limb;
  const drop = hipY - ankle - limb.lift;
  const half = Math.acos(min(1,hypot(drop,limb.x)/(2*leg)));
  thigh.rotation.z = Math.atan2(limb.x, drop) + half;
  shin.rotation.z = -2*half;
  foot.rotation.z = limb.toe - thigh.rotation.z - shin.rotation.z;
  upper.rotation.x = -d*(.103 + .12*flight);
  upper.rotation.z = -.145 - .21*run - swing*(.36+.49*run) + .013*breath;
  lower.rotation.z = .21 + run*1.07 + .36*flight - .1*swing;
  lower.rotation.x = d*(.045 + run*.115);
}

export function createAvatar() {
  const mesh = new THREE.Group();
  mesh.name = 'rambla-runner';
  const hips = part(mesh, 'hips', 0, .986, 0, [
    [pants, oval(-.013,0,0,.126,.12,.185,16)],
  ]);
  const torso = jacket(hips);
  const {head, tail} = portrait(torso);
  const left = limbs(hips, torso, -1), right = limbs(hips, torso, 1);
  const shadow = contactShadow();
  mesh.add(shadow);

  let time = 0, phase = 0, stepping = false, move = 0, run = 0, flight = 0, reach = 0;
  let lastHeading, bank = 0, fall = 0, landing = 0, floor = 0;
  function update(walker, dt) {
    const { pos, heading, grounded, verticalSpeed } = walker;
    mesh.position.set(pos.x,pos.z,-pos.y);
    mesh.rotation.y = heading;
    dt = min(.1,max(0,dt));
    time += dt;
    const speed = min(5.4,abs(walker.speed));
    const rate = grounded ? stepRate(speed) : 0;
    const follow = 1-Math.exp(-14*dt);
    const delta = heading - (lastHeading ?? heading);
    const turn = Math.atan2(sin(delta),cos(delta)) / max(dt,.001);
    lastHeading = heading;
    bank += (max(-1,min(1,turn*.28)) - bank) * follow;
    run += (smoothstep(speed,1.65,5.4) - run) * follow;
    move += (smoothstep(speed,0,.95) - move) * follow;
    flight += (Number(!grounded) - flight) * (1-Math.exp(-19*dt));
    if (grounded) {
      floor = pos.z;
      landing = max(landing,min(1,fall/5));
      fall = 0;
    } else {
      floor = walker.floorZ ?? floor;
      fall = max(fall,-verticalSpeed);
    }
    landing *= Math.exp(-11*dt);
    const height = max(0,pos.z-floor);
    shadow.position.y = .018-height;
    shadow.scale.set(.44+height*.14,1,.34+height*.14);
    shadow.material.opacity = .42/(1+height*3);

    const duty = lerp(.515,.29,run);
    const ascent = smoothstep(verticalSpeed,-5,2);
    if (rate) phase = ((stepping ? phase : 0) + dt*rate*.5) % 1;
    stepping = rate > 0;
    reach += ((rate ? min(.51,speed*duty/rate) : 0) - reach)*follow;
    step(left,(phase+.75)%1,duty,reach,run,move,flight,ascent);
    step(right,(phase+.25)%1,duty,reach,run,move,flight,ascent);

    const breath = sin(time*2.3);
    const bob = cos((phase-.145*run)*tau*2);
    const stance = .986 - move*(.044+.044*run) + (.019+.028*run)*bob*move;
    // Bound pelvis height by the reach of BOTH legs, avoiding skating or
    // hyperextended knees when the stride changes with acceleration.
    const hipY = min(stance - .091*landing + breath*.002,
      ankle + left.lift + Math.sqrt(4*leg*leg-left.x*left.x),
      ankle + right.lift + Math.sqrt(4*leg*leg-right.x*right.x));
    hips.position.set(0,hipY,.022*sin(tau*phase)*move);
    torso.rotation.set(bank*(.06+.17*run), .105*right.swing, -.035*move-.148*run-.1*landing+.009*breath);
    head.rotation.set(-torso.rotation.x*.6,bank*.3-torso.rotation.y*.72+.045*sin(time*1.43)*(1-move),
      -torso.rotation.z*.76 + move*.024*bob);
    tail.rotation.z = -.07 - .28*run + .22*move*sin(phase*tau*2-.45) - flight*.31;
    tail.rotation.x = bank*.31 + .125*right.swing;
    articulate(left,hipY,run,flight,breath);
    articulate(right,hipY,run,flight,breath);
  }
  return {mesh, update};
}
