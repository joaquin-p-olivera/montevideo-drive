import { useMineralScan } from './masonry.js';
import { loadTiled } from './exterior.js';
import { reflectStreetLife } from './shop-reflections.js';
import { motionLook, daylightBalance } from './motion-look.js';
import { diagnostics } from './diagnostics.js';
import { loadPanels, fetchPanels } from './panels.js';
import { useRapier } from './physics-mode.mjs';
import { solanoWalk } from './solano-walk.js';
import { roadSampler } from './wheel-contact.js';
import { treeTextures } from './tree-textures.js';
import { climates, exposure, filmLUT, coastalSky } from './weather.js';
import { rainMirror, roadUniforms, loadDetail } from './rain.js';
import { vergeGrass } from './verge-grass.js';
import { canopyTime, canopyEye } from './canopy.js';
import { detailSun, followSun, urbanLight } from './urban-light.js';
import { streetReflections } from './street-reflections.js';
import { streetContact, groundContacts } from './street-contact.js';
import { reflectSkyline } from './car-finishes.js';
import { shopReflections } from './shop-reflections.js';
import { warmShopReflections } from './shop-warmup.js';
import { optimizeParkedCars } from './parked-detail.js';
import { cullSurroundings } from './surface-cull.js';
import { buildRoadSigns, resolveSigns } from './road-signs.js';
// Buceo web demo: entry point (renderer, sky and time of day, UI, main loop).
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SceneGTAOPass } from './normal-pass.js';
import { compactSMAA, daylightDetail } from './compact-smaa.js';
import { cullShadowCasters } from './shadow-casters.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { Ground, loadCity } from './data.js';
import { buildBalconies, buildBuildings, buildClouds, buildFillerCity, fillerTrees, buildSea, buildStreets, buildSurroundings, buildTerrain, toThree } from './world.js';
import { lampHeads, buildProps } from './props.js';
import { drivingAudio } from './driving-audio.mjs';
import { OnFoot } from './on-foot.mjs';
import { Car, Drone, Input } from './player.js';
import { carMaterials, loadCarModels, setCarLightsNight } from './cars.js';
import { Traffic, TrafficLights } from './traffic.js';
import { Pedestrians } from './pedestrians.js';
import { attachFog, fogUniforms } from './fog.js';
import './skylight.js';
import { InstanceCuller } from './cull.js';
import { UltraUpdates } from './ultra-updates.js';
import { setupTouch } from './touch.js';
import { sessionLink } from './session-report.mjs';
import { FramePacer, GAME_FPS, gameQuality } from './frame-pacer.mjs';
import { DynamicResolution, FrameMeter, initialScale } from './frame-budget.js';
import { buildFurniture, buildMedians, buildCables } from './furniture.js';
import { buildBuildingDetails } from './bdetails.js';
import { buildPalms } from './palms.js';
import { solanoDetails, pruneSolanoHouses, riveraPalms, verdiWalls, verdiDetails, gradeVerge } from './solano.js';
import { buildHouses } from './houses.js';
import { buildLampMap, attachLampLight, lampUniforms } from './lamplight.js';
import { retainingWalls } from './retaining.js';
import { flattenSetbacks } from './ground-repair.js';
import { beachAccess } from './beach.js';
import { buildRamblaWall, buildParador } from './rambla.js';

import { gameTaxi } from './game-taxi.mjs';
import { gameNavigation } from './game-navigation.mjs';
import { createGameSave, applyPreferences } from './game-save.mjs';

const ASSETS = './assets';
const BUILD_ID = window.BUILD_ID || 'dev';
const withVersion = (url) => `${url}?v=${BUILD_ID}`;
const params = new URLSearchParams(location.search);
const sceneLab = typeof __SCENE_LAB__ !== 'undefined' && __SCENE_LAB__;
if (sceneLab) {
  params.set('quality','ultra');
  if (!params.has('hour')) params.set('hour','16');
}
const TEST_MODE = params.has('test');
const IS_MOBILE = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 700;
const save = sceneLab || IS_MOBILE || TEST_MODE ? null : createGameSave(params);
applyPreferences(params, save?.saved);
const QUALITY = gameQuality(params, IS_MOBILE);
const qualityName = {low:'Baja', medium:'Media', high:'Alta', ultra:'Ultra'}[QUALITY];
document.documentElement.dataset.quality = QUALITY;
document.documentElement.dataset.fpsLimit = String(GAME_FPS);
// Existing capture tools read this field in manual test mode.
if (TEST_MODE) {
  const field = document.createElement('input');
  field.type = 'hidden';
  field.id = 'quality';
  field.value = QUALITY;
  document.body.append(field);
}
const ULTRA = QUALITY === 'ultra';
const look = motionLook(params, ULTRA && !IS_MOBILE);
const stableTaa = ULTRA && params.get('stableTaa') !== '0';
const stableLines = ULTRA && !IS_MOBILE && params.get('stableLines') !== '0';
const grassAhead = ULTRA && !IS_MOBILE && params.get('grassAhead') !== '0';
const recoverScale = ULTRA && !IS_MOBILE && !TEST_MODE && params.get('recoverScale') !== '0';
const weatherMenu=document.getElementById('weather');
weatherMenu.hidden=!ULTRA;
weatherMenu.value=ULTRA && Object.hasOwn(climates,params.get('weather')) ? params.get('weather') : 'clear';
const DESKTOP = ULTRA || QUALITY === 'high';
const log = (...a) => console.info('[app]', ...a);

// ---------- helpers ----------

function setProgress(text, frac) {
  const el = document.getElementById('loading-text');
  if (el) el.textContent = frac === undefined ? text : `${text} ${Math.round(frac * 100)}%`;
}

// Time of day in Montevideo (where the map is), whatever the player's own time zone: the sun is placed for it.
const MAP_TIME_ZONE = 'America/Montevideo';
function montevideoHour(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: MAP_TIME_ZONE, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
    .formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value || 0);
  return get('hour') + get('minute') / 60;
}

function loadTexture(url) {
  return new Promise((resolve, reject) => new THREE.TextureLoader().load(url, resolve, undefined, reject));
}

// Sun position for Montevideo in December, from local hour (approximate, good enough for looks).
function sunDirection(hour) {
  const s = (hour - 13) / 7.2;
  const elevation = THREE.MathUtils.degToRad(78 * Math.cos(THREE.MathUtils.clamp(s, -1.6, 1.6) * Math.PI / 2));
  const azimuth = THREE.MathUtils.degToRad(-118 * s); // from north, clockwise
  const local = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation));
  return toThree(local.x, local.y, local.z).normalize();
}

const maxScale=()=>Math.min(devicePixelRatio, ULTRA ? 2 : DESKTOP ? 1.5 : 1.0);

function createRenderer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: TEST_MODE });
  renderer.setPixelRatio(ULTRA && !TEST_MODE ? initialScale(maxScale(),innerWidth,innerHeight) : maxScale());
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.6;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  document.getElementById('app').appendChild(renderer.domElement);
  return renderer;
}

class Atmosphere {
  constructor(renderer, scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    if (DESKTOP) {
      // Retain the full sky radiance for PMREM. Compress the bright horizon
      // only for the visible dome, before ACES rolls off the highlights.
      this.sky.material.fragmentShader=this.sky.material.fragmentShader.replace(
        'gl_FragColor = vec4( texColor, 1.0 );', `
        float clearDay=smoothstep(.12,.55,vSunDirection.y);
        vec3 polarizer=mix(vec3(.58,.7,.88),vec3(.28,.51,.89),smoothstep(.02,.46,direction.y));
        ${ULTRA ? `
        float bankCover=smoothstep(.52,.97,cloudCoverage);
        // Reduce white clipping over the horizon. In overcast conditions
        // the thicker cloud layer desaturates the blue overhead.
        float altitude=smoothstep(.015,.38,direction.y);
        polarizer*=mix(vec3(.77,.81,.9),vec3(.55,.66,.84),altitude);
        polarizer=mix(polarizer,vec3(.31,.36,.42),bankCover*.84);
        ` : ''}
        gl_FragColor=vec4(texColor*mix(vec3(1.),polarizer,clearDay),1.);`);
    }
    const u = this.sky.material.uniforms;
    u.turbidity.value = 3.5; u.rayleigh.value = 1.6; u.mieCoefficient.value = 0.004; u.mieDirectionalG.value = 0.8;
    if (ULTRA) {
      coastalSky(this.sky);
      u.cloudScale.value=.00046;
      u.cloudCoverage.value=.52;
      u.cloudDensity.value=.68;
      u.cloudSpeed.value=.0000015;
    }
    scene.add(this.sky);
    this.skyScene = new THREE.Scene();
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -170; sc.right = sc.top = 170; sc.near = 1; sc.far = 1400;
    sc.updateProjectionMatrix();
    const resolution = ULTRA ? 4096 : DESKTOP ? 2048 : 1024;
    this.sun.shadow.mapSize.setScalar(Math.min(renderer.capabilities.maxTextureSize, resolution));
    this.sun.shadow.radius = ULTRA ? 1.6 : 1;
    // At a 1400 m depth range the Ultra bias is about 7 cm. A larger
    // offset detaches the shadow from balcony edges and wall bases.
    this.sun.shadow.bias = ULTRA ? -0.00005 : -0.0004;
    this.sun.shadow.normalBias = ULTRA ? 0.028 : 0.06;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xd8dde6, 0x5a5040, 0.6);
    scene.add(this.hemi);
    scene.fog = new THREE.FogExp2(0xb9c7d4, 0.0013);
    this.envTarget = null;
    this.night = 0;
  }

  setHour(hour) {
    const climate=climates[weatherMenu.value];
    this.climate=climate;
    const dir = sunDirection(hour);
    const elev = Math.asin(dir.y);
    const day = THREE.MathUtils.smoothstep(elev, -0.06, 0.12);
    const golden = 1 - THREE.MathUtils.smoothstep(elev, 0.05, 0.45);
    this.night = 1 - day;
    this.sunDir = dir;
    this.sky.material.uniforms.sunPosition.value.copy(dir);
    const su = this.sky.material.uniforms; // hazier, warmer sky near sunset
    su.rayleigh.value = 1.5 + 1.6 * golden; su.turbidity.value = 3.0 + 4.5 * golden; su.mieCoefficient.value = 0.0035 + 0.004 * golden;
    if (ULTRA) {
      su.cloudCoverage.value=climate.cloud;
      su.cloudDensity.value=climate.density;
      su.turbidity.value+=climate.fill*3;
      roadUniforms.uWet.value=climate.rain;
    }
    this.sky.visible = day > 0.02;
    const sunColor = new THREE.Color(0xffffff).lerp(new THREE.Color(0xffa860), golden * 0.85);
    this.sun.color.copy(sunColor);
    // Sun against sky light, measured on sunny Mapillary frames: asphalt in shade reads about a third of the
    // sunlit asphalt (sRGB), the game had two thirds. The sun is stronger and the sky light weaker by day (night
    // values unchanged), so lit surfaces keep their brightness and shadows deepen.
    this.sun.intensity = 4.2 * day * climate.sun;
    if (day < 0.02) { // moonlight
      this.sun.color.set(0x8fa6d6);
      this.sun.intensity = 0.55;
      this.sunDir = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
    }
    if (ULTRA) {
      this.right ??= new THREE.Vector3();
      this.up ??= new THREE.Vector3();
      this.right.crossVectors(this.sun.up, this.sunDir).normalize();
      this.up.crossVectors(this.sunDir, this.right);
    }
    // Approximate diffuse bounce from warm paving on downward-facing surfaces.
    this.hemi.intensity = 0.3 + (ULTRA ? .32*this.night : 0) + (ULTRA ? 0.19 + climate.fill : 0.03) * day;
    if (ULTRA) this.hemi.groundColor.set(0x5a5040).lerp(new THREE.Color(0xb29e82), day);
    const dayFog = new THREE.Color(0xa9b9c6).lerp(new THREE.Color(0xe6c3a0), golden * 0.6);
    const fogColor = new THREE.Color(0x16223a).lerp(dayFog, day);
    this.scene.fog.color.copy(fogColor);
    this.scene.fog.density = 0.0005 + (DESKTOP ? 0.00062 : 0.0003) * day;
    this.scene.fog.density*=climate.haze;
    this.sun.shadow.radius=ULTRA ? 1.85+climate.fill : 1;
    fogUniforms.uMarineHaze.value=ULTRA ? day*.145*climate.haze : 0;
    fogUniforms.uFogSunDir.value.copy(this.sunDir);
    fogUniforms.uFogSunColor.value.copy(day > 0.02 ? new THREE.Color(0xffc488).lerp(new THREE.Color(0xfff0dc), 1 - golden) : fogColor);
    this.scene.background = day > 0.02 ? null : fogColor;
    this.renderer.toneMappingExposure = ULTRA ? 0.62 + .13*this.night - day * (0.078 - golden * 0.07) : 0.62;
    if (look.sun) {
      this.skyTint ??= this.hemi.color.clone();
      const {high,low}=daylightBalance(this.sunDir.y,this.night,climate.sun);
      // Preserve neutral headroom at high sun. At grazing angles let sky
      // light stay cool and the sun warm the directly exposed surfaces.
      this.sun.color.multiply(new THREE.Color(1+.085*low,1-.025*low,1-.14*low));
      this.hemi.color.copy(this.skyTint).multiply(new THREE.Color(1-.10*low,1-.025*low,1+.12*low));
      this.hemi.intensity*=1+.11*high+.18*low;
      fogUniforms.uMarineHaze.value*=1+.38*low+.11*high;
      this.renderer.toneMappingExposure*=1-.038*high+.055*low;
      if(look.radiance) {
        // Keep clear air at the eye. Increase extinction along long avenues.
        const grazing=.19*high+.36*low;
        this.scene.fog.density*=1+grazing;
        fogUniforms.uMarineHaze.value*=1+grazing;
        this.sun.shadow.radius+=.38*high+.58*low;
        this.hemi.groundColor.multiply(new THREE.Color(1+.14*low,1+.05*low,1-.07*low));
      }
    }
    this.baseExposure=this.renderer.toneMappingExposure;
    // environment map from the sky (or a dark night color)
    this.skyScene.clear();
    if (day > 0.02) {
      const sky2 = new Sky();
      if (ULTRA) coastalSky(sky2);
      sky2.scale.setScalar(1000);
      for (const k of Object.keys(this.sky.material.uniforms)) sky2.material.uniforms[k].value = this.sky.material.uniforms[k].value;
      this.skyScene.add(sky2);
      this.skyScene.background = null;
    } else {
      this.skyScene.background = new THREE.Color(0x0a1222);
    }
    this.envTarget?.dispose();
    this.envTarget = this.pmrem.fromScene(this.skyScene, 0);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.12 + (ULTRA ? 0.055 : 0.02) * day;
    log('hour', hour.toFixed(2), 'elevation deg', THREE.MathUtils.radToDeg(elev).toFixed(1), 'night', this.night.toFixed(2));
  }

  follow(target) {
    // keep the shadow frustum around the viewer, snapped to texels to reduce shimmering
    const shadow = this.sun.shadow;
    const texel = (shadow.camera.right - shadow.camera.left) / shadow.mapSize.x;
    // Snap in the light's image plane. World X/Z snapping still lets the
    // projected shadow drift as the camera climbs a slope.
    if (ULTRA) {
      for (const axis of [this.right, this.up]) {
        const d = target.dot(axis);
        target.addScaledVector(axis, Math.round(d / texel) * texel - d);
      }
    } else {
      target.x = Math.round(target.x / texel) * texel;
      target.z = Math.round(target.z / texel) * texel;
    }
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(this.sunDir, 600);
  }
}

function buildMinimap(ground, onPick) {
  const canvas = document.getElementById('minimap');
  const ctx = canvas.getContext('2d');
  const img = new Image();
  img.src = `${ASSETS}/ortho_small.jpg`;
  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    onPick(((e.clientX - r.left) / r.width - 0.5) * ground.w, (0.5 - (e.clientY - r.top) / r.height) * ground.h);
  });
  let oldX,oldY,oldYaw,oldParked;
  return (x, y, yaw, parked) => {
    if (img.complete && x===oldX && y===oldY && yaw===oldYaw && parked===oldParked) return;
    if (img.complete) { oldX=x; oldY=y; oldYaw=yaw; oldParked=parked; }
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    if (img.complete) ctx.drawImage(img, 0, 0, W, H);
    if (parked) {
      ctx.save();
      ctx.fillStyle = '#1689cd';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc((parked.x / ground.w + .5) * W, (.5 - parked.y / ground.h) * H, 7, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    const px = (x / ground.w + 0.5) * W, py = (0.5 - y / ground.h) * H;
    ctx.save();
    ctx.translate(THREE.MathUtils.clamp(px, 4, W - 4), THREE.MathUtils.clamp(py, 4, H - 4));
    ctx.rotate(-yaw);
    ctx.fillStyle = '#ffcf33';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, 5.5); ctx.lineTo(-3, 0); ctx.lineTo(-6, -5.5); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  };
}

// Final look: gentle contrast curve, warm highlights / cool shadows, saturation and vignette (display space).
const GradeShader = {
  uniforms: { uSunBalance: { value:new THREE.Vector2() }, uFilm:{value:null}, tDiffuse: { value: null }, uUltra: { value: Number(ULTRA) }, uWarm: { value: 1 }, uNight: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec2 uSunBalance; uniform highp sampler3D uFilm; uniform sampler2D tDiffuse; uniform float uUltra; uniform float uWarm; uniform float uNight; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float daylight = uUltra * (1.0 - uNight);
      c = mix(vec3(l), c, 1.12 - 0.035 * daylight - 0.1 * uNight);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.35 - 0.045 * daylight);
      vec3 shadowTint = vec3(0.92, 0.98, 1.06), lightTint = mix(vec3(1.0), vec3(1.06, 1.01, 0.92), uWarm);
      c *= mix(mix(shadowTint, lightTint, smoothstep(0.1, 0.8, l)), vec3(1.0), daylight * 0.55);
      if (uUltra>.5) {
        vec3 film=texture(uFilm,(clamp(c,0.,1.)*16.+.5)/17.).rgb;
        c=mix(c,film,.36+.52*daylight);
        // The film curve pushes sunlit pale surfaces towards paper white.
        // Bend the shoulder gradually, protecting near-white glints and
        // keeping dark shop glass neutral. Leave night exposure untouched.
        float shoulder = smoothstep(.56,.93,l)*(1.-smoothstep(.93,1.,l));
        c *= 1.-daylight*.067*shoulder;
        // Split tone by the height of the sun. Limit both ends of the
        // curve so specular peaks and deep shadows remain neutral.
        float shade=(1.-smoothstep(.18,.55,l))*smoothstep(.04,.18,l);
        float sunlit=smoothstep(.42,.76,l)*(1.-smoothstep(.84,.99,l));
        c*=1.+shade*vec3(-.078,.005,.105)*(uSunBalance.x+.55*uSunBalance.y)
          +sunlit*vec3(.048,.012,-.073)*uSunBalance.x;
        ${look.radiance ? `
        // Lift the toe below middle grey and roll the highlights into
        // warm paper white. Desaturate only high-chroma display colours.
        float solar=clamp(uSunBalance.x+uSunBalance.y,0.,1.);
        float tone=dot(c,vec3(.2126,.7152,.0722));
        float chroma=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
        float toe=smoothstep(.012,.135,tone)*(1.-smoothstep(.14,.46,tone));
        float mid=smoothstep(.16,.62,tone)*(1.-smoothstep(.62,.96,tone));
        c=mix(c,vec3(tone),solar*(.047+.115*smoothstep(.18,.63,chroma)));
        c+=solar*(vec3(.026,.032,.039)*toe+vec3(.024,.013,-.002)*mid);
        ` : ''}
        // Preserve legibility away from lamp pools without flattening signs.
        c+=vec3(.072,.086,.123)*uNight*sqrt(max(c,vec3(0.)))*(1.-smoothstep(.07,.58,l));
      }
      vec2 d = vUv - 0.5;
      c *= 1.0 - (0.32 - 0.21 * daylight) * dot(d, d) * 2.0;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

// ---------- main ----------

async function main() {
  const renderer = createRenderer();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.3, 6000);
  const uniforms = { uNight: { value: 0 } };

  setProgress('Cargando ciudad…', 0);
  const panelModel=DESKTOP && params.get('panels')!=='0'
    ? fetchPanels(withVersion(ASSETS+'/panels.bin')) : null;
  const [city, ortho, treeDetail] = await Promise.all([
    loadCity(ASSETS, (f) => setProgress('Cargando ciudad…', f), BUILD_ID),
    loadTexture(withVersion(`${ASSETS}/ortho.jpg`)),
    DESKTOP ? treeTextures() : null,
    ULTRA && loadDetail(renderer),
  ]);
  const props = await (await fetch(withVersion(`${ASSETS}/props.json`))).json();
  ortho.colorSpace = THREE.SRGBColorSpace;
  ortho.anisotropy = renderer.capabilities.getMaxAnisotropy();
  setProgress('Armando escena…');
  const ground = new Ground(city);
  ground.roadAt=roadSampler(city.arrays);

  const atmosphere = new Atmosphere(renderer, scene);
  const surveyed = solanoDetails(city, ground, uniforms.uNight);
  scene.add(...surveyed);
  flattenSetbacks(city, ground);
  gradeVerge(surveyed,ground);
  const beach = beachAccess(city, ground);
  if (beach.length) scene.add(...beach);
  scene.add(...buildRamblaWall(props.rambla, ground), ...buildParador(ground));
  city.rambla = props.rambla;
  const streetCity=solanoWalk(city,ground);
  const contact = ULTRA ? streetContact(streetCity, props, ground.roadAt) : null;
  const terrainMesh = buildTerrain(city, ground, ortho, contact);
  const grass=(DESKTOP || params.has('grass')) ? vergeGrass(ground,ortho,props.palms,grassAhead) : null;
  const viewDirection=new THREE.Vector3();
  if(grass) scene.add(grass.mesh);
  const surroundings = buildSurroundings(city, ground);
  if (DESKTOP && !IS_MOBILE) cullSurroundings(surroundings);
  scene.add(terrainMesh, surroundings, buildFillerCity(city, ground));
  const residential = verdiWalls(surveyed);
  const panels=loadPanels(await panelModel,city,props.bdetails,uniforms.uNight,ULTRA);
  if (panels) city.panelCuts=panels.walls;
  roadUniforms.uWear.value=Number(look.wear);
  roadUniforms.uWaterFinish.value=Number(look.water);
  if (look.mineral) useMineralScan(loadTiled('gravel_concrete_diff'));
  const streetscape = [...buildBuildings(city, ortho, uniforms, residential), ...buildStreets(streetCity, contact, props.network), buildBalconies(city,residential)];
  if (panels) streetscape.push(...panels.meshes);
  scene.add(...streetscape);
  const reflectShops = ULTRA && shopReflections(scene, camera, scene.getObjectByName('Solano shop glazing'),
    [...streetscape, ...surveyed, atmosphere.sun, atmosphere.hemi, atmosphere.sky]);
  const walls = retainingWalls(city, ground);
  if (walls) scene.add(...walls);
  const clouds = buildClouds();
  scene.add(clouds);
  const closeSun=ULTRA && params.get('cascades')!=='0' && detailSun(scene);
  const sea = buildSea(QUALITY,ground);
  if (sea.material.uniforms?.estuary) sea.material.uniforms.estuary.value=Number(look.water);
  sea.userData.noAO = true;
  scene.add(sea);
  props.trees = props.trees.concat(fillerTrees(city, ground));
  setProgress('Cargando autos…');
  const requestedVehicle = params.get('vehicle');
  const selected = ['sedan','suv','van','hatch'].includes(requestedVehicle) ? requestedVehicle : 'sedan';
  const coachwork = DESKTOP && !IS_MOBILE && params.get('coachwork')!=='0' &&
    !(params.get('visualOff')||'').split(',').some(k=>k==='all'||k==='fleet');
  const models = await loadCarModels('./models', look.fleet, coachwork ? {type:selected,version:BUILD_ID} : null);
  const lights = new TrafficLights(props.lights || [], city.arrays, ground);
  const parkedModels = ULTRA && !IS_MOBILE && params.get('parkedLOD') !== '0'
    ? optimizeParkedCars(models) : models;
  const propSet = buildProps(props, ground, parkedModels, lights.items, {...treeDetail,terminal:look.trees});
  const palms = buildPalms(riveraPalms(surveyed,ground,props.palms));
  if (contact) groundContacts(contact,ground,[...propSet.meshes,...palms,lights.poles,...surveyed],props.stops);
  const probe = ULTRA && streetReflections(ground, atmosphere, uniforms.uNight, streetscape, surveyed, carMaterials, terrainMesh,
    [...propSet.meshes,...palms],city,look.probe);
  if (!ULTRA) reflectSkyline(carMaterials.glass,ground,uniforms.uNight);
  scene.add(...propSet.meshes);
  scene.add(...lights.meshes);
  const traffic = new Traffic(props.network || [], models, lights, Number(params.get('traffic') ?? 12), ground, props.stops,
    params.has('bus') ? params.get('bus')==='1' : undefined);
  if (traffic.meshes.length) scene.add(...traffic.meshes);
  const people = new Pedestrians(props.walkways || [], Number(params.get('people') ?? (DESKTOP ? 160 : 70)),
    traffic, props.lights, city.arrays);
  scene.add(...people.meshes);
  const signs = resolveSigns(props.furniture);
  scene.add(...buildFurniture(signs.furniture), ...buildRoadSigns(ground, signs.posts));
  scene.add(buildMedians(props.medians, ground));
  scene.add(buildCables(props.cables));
  scene.add(...buildBuildingDetails(verdiDetails(panels?.details || props.bdetails,surveyed)));
  scene.add(...palms);
  scene.add(...buildHouses(pruneSolanoHouses(props.houses, surveyed, ground)));

  let lab;
  if (ULTRA && (params.get("riveraLab") || look.shops || look.trees)) {
    const { riveraLab } = await import("./rivera-lab/index.js");
    lab = await riveraLab(scene,params,look);
  }
  let study;
  if (typeof __SCENE_LAB__ !== 'undefined' && __SCENE_LAB__ && ULTRA) {
    const { prepare } = await import('./scene-lab/index.js');
    study = await prepare({scene, ground, renderer, params, sky: atmosphere.sky, parkedModels, version: BUILD_ID, night: uniforms.uNight});
  }
  const reflectRain=ULTRA && rainMirror(scene,camera,ground,
    scene.children.filter(o=>o!==sea && o!==closeSun && o!==terrainMesh));
  attachFog(scene);
  const openings=ULTRA ? surveyed.flatMap(m=>m.userData.shopOpenings || []) : [];
  buildLampMap(lampHeads(props.lamps, ground), ground, openings);
  attachLampLight(scene);
  // per-instance culling of the static city-wide instanced meshes (moving traffic, people and signals excluded)
  if (params.has('test')) window.__scene = scene;
  const culler = new InstanceCuller(look.lod);
  const dynamic = new Set([...traffic.meshes, ...people.meshes, ...lights.meshes]);
  scene.traverse((o) => { if (o.isInstancedMesh && !dynamic.has(o) && (o.count >= 32 || o.userData.instanceLOD)) culler.add(o); });
  const lastCull = new THREE.Vector3(1e9, 0, 0);
  const lastEye = lastCull.clone();
  const composer = new EffectComposer(renderer);
  const colorPass = new RenderPass(scene, camera);
  composer.addPass(colorPass);
  const quality = QUALITY;
  const gtao = new SceneGTAOPass(scene, camera, innerWidth, innerHeight, undefined,
    ULTRA ? { radius: 1.35, distanceExponent: 1.8, thickness: 0.55, scale: 1.05, samples: 32 } :
    { radius: 2.5, distanceExponent: 1.5, thickness: 2.0, scale: 1.2, samples: quality === 'high' ? 16 : 8 },
    ULTRA ? { samples: 24, radius: 5, rings: 3 } : undefined);
  gtao.blendIntensity = ULTRA ? 0.78 : 0.9;
  gtao.enabled = quality !== 'low';
  composer.addPass(gtao);
  const light=ULTRA && !params.has('direct') ? urbanLight(camera,gtao,params,look.radiance) : null;
  if(light) composer.addPass(light.hdr);
  if(light && lab) lab(composer,light,ground,roadUniforms.uWet);
  study?.lighting({composer, light, gtao, wet:roadUniforms.uWet});
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.6, 0.9);
  // A single invalid HDR sample can spread to the entire frame through
  // the bloom mip chain. Reject it at half resolution before the first blur.
  const highPass=bloom.materialHighPassFilter;
  highPass.fragmentShader=highPass.fragmentShader.replace(
    'float v = luminance( texel.xyz );',
    `if (any(isnan(texel)) || any(isinf(texel))) {
      gl_FragColor=vec4(0.);
      return;
    }
    float v = luminance( texel.xyz );`);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  if (ULTRA) grade.uniforms.uFilm.value=filmLUT();
  composer.addPass(grade);
  study?.finish(composer);
  for(const pass of light?.passes || []) composer.addPass(pass);
  const smaa = compactSMAA(new SMAAPass(), DESKTOP && !IS_MOBILE && params.get('compactSmaa') !== '0');
  if (ULTRA && !IS_MOBILE) daylightDetail(smaa, uniforms.uNight, {
    stableLines, detail: params.get('detail') !== '0',
  });
  composer.addPass(smaa);
  atmosphere.sky.userData.noAO = true;
  clouds.userData.noAO = true;
  scene.traverse((o) => {
    if (o.name === 'tree-crowns') { o.userData.noAO = true; if (!DESKTOP) o.castShadow = false; }
  });
  log('quality', quality, 'pixel ratio', renderer.getPixelRatio());

  const input = new Input(renderer.domElement);
  const drone = new Drone(ground);
  const vehicle = models[selected] ? selected : 'sedan';
  document.documentElement.dataset.vehicle = vehicle;
  const vehicleMenu = document.getElementById('vehicle');
  vehicleMenu.value = vehicle;
  vehicleMenu.hidden = IS_MOBILE;
  for (const option of vehicleMenu.options) option.disabled = !models[option.value];
  vehicleMenu.addEventListener('change', () => {
    const url = new URL(location.href);
    url.searchParams.set('vehicle', vehicleMenu.value);
    location.assign(url.href);
  });
  const car = new Car(ground, scene, models[vehicle]?.player ?? models[vehicle], vehicle);
  if(look.mirrors && reflectShops) reflectStreetLife(propSet.meshes,traffic.meshes,car.mesh);
  const foot = IS_MOBILE ? null : new OnFoot(car, city.arrays, scene);
  const interactionHint = document.getElementById('interaction');
  let message = '', messageUntil = 0;
  let mode = 'drone';
  traffic.attachPlayer(car, propSet.parked);
  const tallest = city.buildings.reduce((best, b, i) => (b[1] > best.h ? { h: b[1], i } : best), { h: 0, i: 0 });
  const T = city.tallest || { x: 0, y: 250, top: 40 };
  drone.place(T.x + 160, T.y - 520, 75, T.x, T.y, T.top * 0.5);

  // The initial aerial view is over water. Use the southbound lane of
  // Solano López for the first drive and its route preview. Once the drone
  // moves, C keeps the usual nearest-road behaviour.
  const aerial = { x: drone.pos.x, y: drone.pos.y };
  const solano = { pos: { x: -67.6, y: 156.94 }, yaw: -.93 };
  const launch = () => !IS_MOBILE && drone.pos.x === aerial.x && drone.pos.y === aerial.y
    ? solano : drone;

  // Settle the controller before enabling input, including the test hooks.
  if (useRapier(params, IS_MOBILE)) await car.loadPilot();
  else document.documentElement.dataset.physics = 'js';

  const ui = {
    mode: document.getElementById('btn-mode'), time: document.getElementById('time'), timeLabel: document.getElementById('time-label'),
    night: document.getElementById('btn-night'), hud: document.getElementById('hud-speed'), fps: document.getElementById('fps'),
  };
  // the game clock follows the real local time until the player picks a time (slider or day/night button)
  let liveClock = !params.has('hour');

  let currentHour,adaptation=1;
  function setWeather(value,h=currentHour) {
    if (!ULTRA || !Object.hasOwn(climates,value)) return;
    weatherMenu.value=value;
    setHour(h);
  }
  weatherMenu.addEventListener('change',()=>{
    setWeather(weatherMenu.value);
    const url=new URL(location.href);
    url.searchParams.set('weather',weatherMenu.value);
    history.replaceState(null,'',url);
  });
  function setHour(h) {
    currentHour=h;
    atmosphere.setHour(h);
    study?.sun(atmosphere);
    car.wet = atmosphere.climate.rain;
    light?.reset();
    clouds.visible=!ULTRA || atmosphere.night>.98;
    const n = atmosphere.night;
    uniforms.uNight.value = n;
    lampUniforms.uLampNight.value = n*(ULTRA ? 1.12 : 1);
    propSet.setNight(n);
    setCarLightsNight(n,car.wet);
    car.setNight(n);
    bloom.enabled = n > 0.3;
    bloom.strength = 0.35 * n;
    bloom.radius = 0.25;
    bloom.threshold = 0.8;
    grade.uniforms.uNight.value = n;
    if(look.sun) {
      const {low,high}=daylightBalance(atmosphere.sunDir.y,n,atmosphere.climate.sun);
      grade.uniforms.uSunBalance.value.set(low,high);
    }
    const golden = 1 - THREE.MathUtils.smoothstep(Math.asin(atmosphere.sunDir.y), 0.05, 0.6);
    grade.uniforms.uWarm.value = (0.4 + 0.6 * golden) * (1 - n);
    const cm = clouds.userData.material.uniforms;
    cm.uSun.value.copy(atmosphere.sun.color).multiplyScalar(n > 0.5 ? 0.08 : 1.25);
    cm.uSunDir.value.copy(atmosphere.sunDir);
    cm.uShade.value.setRGB(0.55, 0.6, 0.68).multiplyScalar(n > 0.5 ? 0.05 : 1);
    ui.time.value = h;
    const hh = Math.floor(h), mm = Math.round((h - hh) * 60);
    ui.timeLabel.textContent = `${String(hh).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`;
  }

  function selectMode(m) {
    mode = m;
    document.documentElement.dataset.mode = mode;
    ui.mode.textContent = mode !== 'drone' ? '🚁 Dron (C)' : car.parked ? 'A pie (C)' : '🚗 Auto (C)';
    messageUntil = 0;
    input.consumeLook();
    input.wheel = 0;
    log('mode', m);
  }

  function taxiBusy() {
    if (!taxi?.active) return false;
    message = 'K · Cancelá el viaje antes de cambiar de modo';
    messageUntil = elapsed + 2;
    return true;
  }

  function setMode(m) {
    if (taxiBusy()) return;
    foot?.camera.cancel();
    if (car.parked) {
      // A drone excursion leaves the driver and the car where they were.
      if (m === 'drone') {
        const { pos, heading } = foot.walker;
        drone.place(pos.x, pos.y, pos.z + 25);
        drone.yaw = heading;
        foot.avatar.mesh.visible = true;
      } else {
        foot.camera.reset(camera, foot.walker);
        m = 'walk';
      }
      selectMode(m);
      return;
    }
    selectMode(m);
    if (m === 'car') {
      // drop the car on the nearest road point in front of the drone
      const { pos, yaw } = launch();
      let best = null;
      for (let r = 0; r < 200 && !best; r += 2) for (let k = 0; k < 24 && !best; k++) {
        const a = (k / 24) * Math.PI * 2;
        const x = pos.x + Math.cos(a) * r, y = pos.y + Math.sin(a) * r;
        if (ground.inside(x, y) && ground.pavedAt(x, y) && !car.blocked.call({ ...car, heading: yaw, ground }, x, y)) best = [x, y];
      }
      const [x, y] = best || [pos.x, pos.y];
      car.place(x, y, yaw);
      car.mesh.visible = true;
    } else {
      car.mesh.visible = false;
      drone.place(car.pos.x, car.pos.y, Math.max(drone.pos.z, car.z + 25));
      drone.yaw = car.heading;
    }
  }

  function interact() {
    if (!foot || mode === 'drone' || taxiBusy()) return;
    const entering = mode === 'walk';
    const reason = entering ? foot.enter(camera) : foot.exit(camera, input);
    if (reason) {
      message = reason;
      messageUntil = elapsed + 2;
      return;
    }
    traffic.walker = entering ? null : foot.walker;
    selectMode(entering ? 'car' : 'walk');
    sound?.door(entering);
  }

  function updatePrompt() {
    let text = '';
    if (elapsed < messageUntil) text = message;
    else if (mode === 'car' && !taxi?.active && foot.stopped) text = 'F · Bajar del auto';
    else if (mode === 'walk') {
      const {x,y} = foot.walker.pos;
      const distance = Math.hypot(x-car.pos.x, y-car.pos.y);
      if (distance > 4) text = 'Auto a ' + Math.round(distance) + ' m · Punto azul en el mapa';
      else text = foot.canEnter() ? 'F · Subir al auto' : 'Acercate a una puerta delantera';
    }
    if (interactionHint.textContent !== text) interactionHint.textContent = text;
  }

  function pickDrone(x, y) {
    if (taxiBusy()) return;
    if (mode !== 'drone') setMode('drone');
    drone.place(x, y, Math.max(ground.heightAt(x, y), ground.roofAt(x, y), 0) + 60);
    navigation?.refresh(0);
  }

  const framePacer = new FramePacer();
  const minimap = IS_MOBILE && buildMinimap(ground, pickDrone);
  const navigation = !IS_MOBILE ? gameNavigation({
    ground, city, props, car, drone, foot, launch, getMode: () => mode, onPick: pickDrone,
    pause(paused) {
      input.keys.clear();
      input.consumeLook();
      input.wheel = 0;
      framePacer.reset();
      meter.reset();
      dynres?.reset();
      light?.reset();
      sound?.pause(paused);
    },
  }) : null;

  ui.mode.addEventListener('click', () => setMode(mode === 'drone' ? 'car' : 'drone'));
  ui.time.addEventListener('input', () => { liveClock = false; setHour(Number(ui.time.value)); });
  ui.night.addEventListener('click', () => { liveClock = false; setHour(atmosphere.night > 0.5 ? 12 : 21.5); });
  addEventListener('keydown', (e) => {
    if (document.getElementById('loading')) return;
    if (navigation?.open) {
      if (!e.repeat && (e.code === 'Escape' || e.code === 'KeyM')) {
        e.preventDefault();
        navigation.close();
      }
      return;
    }
    if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.('input,select,textarea')) return;
    // A toolbar click can leave its button focused. Space is jump/brake
    // while playing, even after switching cameras with the mouse.
    if (e.code === 'Space' && mode !== 'drone')
      e.preventDefault();
    if (e.code === 'KeyM') navigation?.show();
    if (e.code === 'KeyT' || e.code === 'KeyK') taxi?.key(e.code);
    if (e.code === 'KeyF') interact();
    if (e.code === 'KeyC') setMode(mode === 'drone' ? 'car' : 'drone');
    if (e.code === 'KeyN') ui.night.click();
  });
  // phones: on-screen joystick and buttons
  if (IS_MOBILE || navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches) setupTouch(input, () => mode);
  const dynres = TEST_MODE ? null : new DynamicResolution(renderer, composer, renderer.getPixelRatio(), ULTRA);
  const meter = new FrameMeter();
  // Allocate shadow-only objects after the post-processing noise textures.
  // Three uses the same random stream for object UUIDs and GTAO noise.
  if (closeSun && !IS_MOBILE && params.get('shadowCull') !== '0') {
    cullShadowCasters(culler, atmosphere.sun, closeSun);
  }
  const updates = ULTRA && new UltraUpdates(!IS_MOBILE && params.get('shopReuse') !== '0');
  const adaptivePasses = !IS_MOBILE && params.get('pressure') !== '0';
  const forcePressure = TEST_MODE && params.get('pressure') === '1';
  if (updates) atmosphere.sun.shadow.autoUpdate=false;
  const session = !IS_MOBILE && !TEST_MODE && params.get('session') === '15'
    ? sessionLink(document.getElementById('diagnostics')) : null;
  const statsPanel=diagnostics(renderer,qualityName+' · '+GAME_FPS+' FPS máx.',!!session || params.get('stats')==='1', { color: colorPass, gtao });
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    if (dynres) {
      dynres.reset();
      const limit=ULTRA ? initialScale(maxScale(),innerWidth,innerHeight) : maxScale();
      dynres.max=limit;
      if (renderer.getPixelRatio()>limit) {
        renderer.setPixelRatio(limit);
        composer.setPixelRatio(limit);
      }
    }
    renderer.setSize(innerWidth, innerHeight);
    framePacer.reset();
    composer.setSize(innerWidth, innerHeight);
    light?.reset();
  });

  setHour(params.has('hour') ? Number(params.get('hour')) : montevideoHour());
  log('clock', liveClock ? `Montevideo local time ${ui.timeLabel.textContent}` : `fixed at ${ui.timeLabel.textContent}`);
  // follow the real clock: re-light once a minute (the sky environment is rebuilt, so not every frame)
  if (liveClock && !TEST_MODE) setInterval(() => { if (liveClock && !document.hidden) setHour(montevideoHour()); }, 60000);
  const sound = !IS_MOBILE && !TEST_MODE ? drivingAudio(car, input, traffic) : null;
  let elapsed = 0;
  let playing = false, nextSave = 0;
  const taxi = !IS_MOBILE ? gameTaxi({
    scene, ground, city, parked: props.cars, car, navigation, getMode: () => mode,
    saved: save?.saved, checkpoint: persist, door: entering => sound?.door(entering),
  }) : null;

  function persist() {
    if (!playing || !save) return;
    const pose = actor => ({ x: actor.pos.x, y: actor.pos.y, heading: actor.heading });
    const nav = navigation.state;
    save.write({
      mode, quality: QUALITY, vehicle, weather: ULTRA ? weatherMenu.value : save.saved?.weather ?? 'clear',
      hour: liveClock ? null : currentHour,
      car: mode === 'car' || car.parked ? pose(car) : null,
      walker: car.parked ? pose(foot.walker) : null,
      drone: mode === 'drone' ? { ...drone.pos, yaw: drone.yaw, pitch: drone.pitch } : null,
      ...taxi.snapshot(),
      destination: taxi.active || (nav.status === 'arrived' && nav.walkDistance <= 6) ? null : nav.destination,
    });
  }

  function restore(saved) {
    const { car: c, walker: w, drone: d } = saved;
    // Traffic, parked cars and even the city geometry may have changed.
    // Discard a blocked pose instead of spawning inside an obstacle.
    if (c && ground.inside(c.x,c.y)) {
      car.place(c.x, c.y, c.heading);
      if (!car.blocked(c.x, c.y)) {
        car.mesh.visible = true;
        car.update(0, input);
        selectMode('car');
        if (w && !foot.exit(camera, input)) {
          if (ground.inside(w.x,w.y) && foot.physics.canStand(w.x,w.y)) {
            foot.walker.place(w.x, w.y, undefined, w.heading);
            foot.avatar.update(foot.walker, 0);
            foot.camera.reset(camera, foot.walker);
          }
          traffic.walker = foot.walker;
          selectMode('walk');
        }
      }
    }
    if (saved.mode === 'drone') {
      if (!car.parked) car.mesh.visible = false;
      drone.place(d.x, d.y, Math.max(d.z, drone.minAltitude(d.x,d.y)));
      drone.yaw = d.yaw;
      drone.pitch = d.pitch;
      selectMode('drone');
    }
    if (mode === 'car' && saved.taxiTrip) taxi.restore();
    else if (saved.destination) navigation.select(saved.destination);
  }

  if (save?.saved) restore(save.saved);
  study?.start(drone, camera, TEST_MODE ? frame : null);

  function frame(dt, wallDt=dt) {
    const timing=statsPanel.enabled;
    if(timing) statsPanel.start(TEST_MODE?0:wallDt);
    elapsed += dt;
    canopyTime.value=elapsed;
    const player = mode === 'walk' ? foot.walker : mode === 'car' ? car : drone;
    let collided = false;
    if (mode === 'walk') foot.update(camera, dt, input);
    else {
      collided = player.update(dt, input);
      player.applyCamera(camera, dt);
      if (mode === 'car') foot?.camera.blendCar(camera, car, dt);
    }
    taxi?.update(dt, collided);
    sound?.update(player, dt);
    camera.updateMatrixWorld();
    canopyEye.value.copy(camera.position);
    const jump = camera.position.distanceTo(lastCull) > 15;
    // Fixed camera tests must not reuse the previous view between culling ticks.
    if (timing) statsPanel.mark('simulation');
    culler.update(camera, dt, jump || TEST_MODE);
    if (timing) statsPanel.mark('culler');
    panels?.update(camera.position);
    camera.getWorldDirection(viewDirection);
    grass?.update(camera.position,viewDirection);
    if (jump) lastCull.copy(camera.position);
    sea.userData.updateVisibility?.(camera);
    sea.userData.update(elapsed, atmosphere.sunDir, atmosphere.sun.color, atmosphere.night, atmosphere.climate?.sun);
    terrainMesh.material.userData.uTime.value = elapsed;
    if (timing) statsPanel.mark('world');
    lights.update(elapsed);
    traffic.update(dt, elapsed, camera.position);
    people.update(dt, elapsed, camera, true);
    if (timing) statsPanel.mark('simulation');
    atmosphere.follow(camera.position.clone().add(viewDirection.multiplyScalar(60)));
    if(closeSun) followSun(closeSun,atmosphere,camera.position);
    if(ULTRA) atmosphere.sky.material.uniforms.time.value=elapsed;
    clouds.userData.material.uniforms.uTime.value = elapsed;
    // medium/low: skip post-processing by day (MSAA from the renderer, no AO); bloom only at night
    const usePost = !params.has('direct') && (DESKTOP || atmosphere.night > 0.3);
    // Account for the whole composer instead of only SMAA's last triangle.
    renderer.info.autoReset = !(timing || (TEST_MODE && usePost));
    if (TEST_MODE && usePost && !timing) renderer.info.reset();
    if (timing) statsPanel.reflections();
    else if (recoverScale && playing) statsPanel.beginBudget();
    if (ULTRA) {
      // An ordinary culling update must not instantly snap the exposure.
      const cut = stableTaa ? camera.position.distanceToSquared(lastEye)>36 : jump;
      lastEye.copy(camera.position);
      adaptation=exposure(ground,camera.position,atmosphere.sunDir,TEST_MODE || cut ? 10 : dt,adaptation);
      renderer.toneMappingExposure=atmosphere.baseExposure*(1+(adaptation-1)*(1-atmosphere.night)*atmosphere.climate.sun);
      const pressure = adaptivePasses && (forcePressure || !!dynres?.pressure);
      updates.update(camera,scene.environment,atmosphere.sun.target.position,dt,pressure && !!closeSun,
        look.mirrors && updates.glassAge+dt>=.08 && reflectShops?.seesTraffic(traffic.cars));
      gtao.setPressure(pressure, dt, TEST_MODE);
      atmosphere.sun.shadow.needsUpdate=updates.far;
      if (timing) statsPanel.mark('other');
      if (updates.wet) {
        reflectRain(renderer);
        if (timing) statsPanel.mark('wet');
      }
    }
    if (probe) {
      probe(renderer,camera,scene.environment,TEST_MODE,dt);
      if (timing) statsPanel.mark('probe');
    }
    if (reflectShops && updates.glass) {
      reflectShops(renderer);
      if (timing) statsPanel.mark('shop');
    }
    if(timing) statsPanel.scene(usePost);
    if (usePost) {
      // The culling origin advances every 15 m even on a straight road.
      // Stable TAA checks the actual frame-to-frame camera delta instead.
      if(jump && !stableTaa) light?.reset();
      light?.begin(atmosphere);
      composer.render(dt);
      light?.end();
    } else renderer.render(scene, camera);
    if (timing) statsPanel.hud();
    else if (recoverScale && playing) statsPanel.endBudget();
    const yaw = mode === 'walk' ? foot.camera.yaw : mode === 'car' ? car.heading : drone.yaw;
    if (navigation) navigation.refresh(dt);
    else minimap(player.pos.x, player.pos.y, yaw);
    if (playing && save && elapsed >= nextSave) {
      persist();
      nextSave = elapsed + 5;
    }
    if (foot) updatePrompt();
    const status = mode === 'walk' ? 'A pie' : mode === 'car' ? `${Math.round(car.speedKmh)} km/h` : `${Math.round(drone.pos.z - Math.max(ground.heightAt(drone.pos.x, drone.pos.y), 0))} m · vel ${Math.round(drone.speed)}`;
    if (ui.hud.textContent!==status) ui.hud.textContent=status;
    if(timing) statsPanel.finish();
  }

  log('ready; tallest building index', tallest.i, 'height', tallest.h);

  // test hooks (used for automated screenshots)
  window.app = {
    view(x, y, z, lx, ly, lz) { setMode('drone'); drone.place(x, y, z, lx, ly, lz); frame(0.016); },
    drive(x, y, heading, seconds = 0) {
      setMode('drone'); drone.place(x, y, 30); drone.yaw = heading; setMode('car');
      input.keys.add('KeyW');
      for (let t = 0; t < seconds; t += 1 / 30) car.update(1 / 30, input);
      input.keys.delete('KeyW');
      frame(0.016);
      return [car.pos.x, car.pos.y, car.heading, car.v];
    },
    weather:setWeather,
    surface:()=>[roadUniforms.uAggregate.value.image.width,roadUniforms.uDrainage.value.image.width,roadUniforms.uMirrorWeight.value],
    hour(h) { setHour(h); frame(0.016); },
    nearPerson(i = 0) {
      for (let t = 0; t < 2; t += 1 / 15) people.update(1 / 15, t, camera);
      const p = people.people[i % people.people.length], q = people.torso;
      const m = new THREE.Matrix4(); q.getMatrixAt(i % people.people.length, m);
      const pos = new THREE.Vector3().setFromMatrixPosition(m);
      setMode('drone'); drone.place(pos.x + 4, -pos.z - 3, pos.y + 1.6, pos.x, -pos.z, pos.y + 1.0); frame(0.016);
    },
    nearTallest(dx, dy, z, lz) { setMode('drone'); drone.place(T.x + dx, T.y + dy, z, T.x, T.y, lz ?? z); frame(0.016); },
    streetView(k = 0, height = 4) {
      const majors = traffic.graph.edges.filter((e) => e.speed > 10 && e.length > 60);
      const e = majors[k % majors.length], i = Math.floor(e.pts.length / 2);
      const p = e.pts[Math.max(i - 1, 0)], q = e.pts[Math.min(i + 1, e.pts.length - 1)];
      for (let t = 0; t < 4; t += 1 / 15) { traffic.update(1 / 15, t); lights.update(t); people.update(1 / 15, t, camera); }
      setMode('drone'); drone.place(p[0] + (e.lane || 0), p[1], p[2] + height, q[0], q[1], p[2] + height - 1.5); frame(0.016);
    },
    eye(x, y, h, lx, ly, lh = h) { const g = ground.heightAt(x, y), gl = ground.heightAt(lx, ly); setMode('drone'); drone.place(x, y, g + h, lx, ly, gl + lh); frame(0.016); },
    sim(seconds = 4) { for (let t = 0; t < seconds; t += 1 / 15) { traffic.update(1 / 15, t); lights.update(t); people.update(1 / 15, t, camera); } frame(0.016); },
    stats() {
      const rows = [];
      scene.traverse((o) => {
        if (!o.isMesh || !o.visible || o.userData.shadowOnly) return;
        const g = o.geometry, tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
        const n = o.isInstancedMesh ? o.count : 1;
        rows.push([o.name || o.material.type + ':' + (o.material.color ? o.material.color.getHexString() : ''), Math.round(tris), n, Math.round(tris * n), o.castShadow]);
      });
      return rows.sort((a, b) => b[3] - a[3]).slice(0, 25);
    },
    render() { frame(0.016); },
    info: () => renderer.info.render,
    timings: () => ({...meter.latest,cpu:statsPanel.cpu(),gpu:statsPanel.gpu(),scale:renderer.getPixelRatio(),
      width:renderer.domElement.width,height:renderer.domElement.height}),
    dbg: () => { const s = atmosphere.sun; return { pos: s.position.toArray().map(Math.round), tgt: s.target.position.toArray().map(Math.round), cam: [s.shadow.camera.left, s.shadow.camera.far, s.shadow.camera.projectionMatrix.elements[0]], map: !!s.shadow.map, int: s.intensity, cast: s.castShadow, enabled: renderer.shadowMap.enabled, type: renderer.shadowMap.type }; },
  };
  document.documentElement.dataset.mode = mode;
  if (reflectShops && !IS_MOBILE && params.get('shopWarmup') !== '0') {
    setProgress('Preparando reflejos…');
    await warmShopReflections(renderer, scene, camera);
  }
  if (TEST_MODE) {
    window.app.variants = () => ({
      seaReuse: !!sea.userData.seaReuse,
      terrainLod: !!terrainMesh.userData.terrainLod,
      aoHalf: !!gtao.halfResolution,
      aoBudget: !!gtao.aoBudget,
      stableTaa: stableTaa && params.has('taa') && params.get('taa') !== '0',
      stableLines, grassAhead,
    });
    window.app.navigation = () => navigation?.state;
    window.app.taxi = (seconds = 0) => {
      if (!taxi || navigation.open || mode !== 'car') return null;
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        const collided = car.update(1/60, input);
        elapsed += 1/60;
        taxi.update(1/60, collided);
        navigation.refresh(1/60);
      }
      return taxi.update(0);
    };
    window.app.onFoot = (seconds = 0) => {
      for (let i = 0; i < Math.round(seconds * 60) && mode === 'walk'; i++)
        foot.update(camera, 1/60, input);
      const w = foot?.walker;
      return { mode, car: car.pos.toArray(), heading: car.heading, parked: !!car.parked,
        pos: w && {...w.pos}, speed: w?.speed, grounded: w?.grounded, yaw: foot?.camera.yaw,
        visible: !!foot?.avatar?.mesh.visible, canEnter: !!foot?.canEnter() };
    };
    document.getElementById('loading').remove();
    frame(0.016);
    window.appReady = true;
    return;
  }
  addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      persist();
      input.keys.clear();
      input.consumeLook();
      input.wheel = 0;
    }
    framePacer.reset();
    meter.reset();
    if (updates) updates.reset();
    dynres.reset();
    light?.reset();
    renderer.setAnimationLoop(document.hidden ? null : animate);
  });
  function animate(t) {
    // One desktop warmup frame behind the opaque start screen.
    if (document.hidden || navigation?.open || (!IS_MOBILE && !playing && framePacer.last !== undefined)) return;
    const dt = framePacer.sample(t);
    if (dt === null) return;
    // Resizing clears the drawing buffer. Do it before drawing the next
    // frame so the compositor never presents an empty resized canvas.
    const cost = recoverScale ? statsPanel.budgetSample(dt,renderer.getPixelRatio()) : null;
    if (dynres.update(dt, GAME_FPS, cost)) light?.reset();
    frame(Math.min(dt,.05),dt);
    session?.sample(dt, renderer.domElement.width, statsPanel.shopMs, GAME_FPS);
    const stats=meter.sample(dt);
    if (stats) {
      const timing=stats.meanMs.toFixed(1)+' ms · p95 '+stats.p95Ms.toFixed(1)+' ms';
      const pixels=renderer.domElement.width+'×'+renderer.domElement.height;
      ui.fps.title=timing+' · '+pixels+' · Clic o F3 para diagnóstico';
      const rate=stats.fps<1 ? '<1' : Math.round(stats.fps);
      ui.fps.textContent=rate+' fps';
    }
  }
  if (!document.hidden) renderer.setAnimationLoop(animate);
  window.appReady = true;
  const play = document.getElementById('play');
  const start = () => {
    framePacer.reset();
    input.keys.clear();
    playing = true;
    sound?.start();
    removeEventListener('keydown', onEnter);
    document.getElementById('loading').remove();
    renderer.domElement.focus?.();
    log('play');
  };
  const onEnter = (e) => { if (e.code === 'Enter' && !e.target.closest('a, #new-game')) start(); };
  document.getElementById('loading-text').style.visibility = 'hidden';
  play.disabled = false;
  play.textContent = save?.saved ? 'Continuar' : 'Play';
  if (save?.saved) {
    const reset = document.getElementById('new-game');
    reset.hidden = false;
    reset.addEventListener('click', () => {
      if (!confirm('¿Borrar la partida y las preferencias guardadas en este navegador?')) return;
      if (save.clear()) location.reload();
      else reset.textContent = 'No se pudo borrar la partida';
    });
  }
  play.addEventListener('click', start);
  addEventListener('keydown', onEnter);
  play.focus();
}

main().catch((err) => {
  console.error(err);
  setProgress(`Error: ${err.message}`);
});
