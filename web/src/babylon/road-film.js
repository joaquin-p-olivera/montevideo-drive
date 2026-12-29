// One clock for the moving glass, spray and traffic. The simulation owns time,
// including during a replay, so a paused car doesn't collect fresh water.
const films = new WeakMap();
export function roadFilm(scene) {
  if (!films.has(scene)) films.set(scene, { time: 0, water: 0, rain: 0 });
  return films.get(scene);
}
export function weatherCar(scene, clock, wet) {
  const state = roadFilm(scene);
  const dt = Math.max(0, clock - state.time);
  state.time = clock;
  state.rain = Number(wet >= 1);
  state.water += (state.rain - state.water) * (1 - Math.exp(-dt * (state.rain ? 1.65 : 0.16)));
}

// A drop field in metres, pinned to the glass or paint. Pre-filter when
// subpixel so the highlights don't shimmer with the wheel/camera motion.
export const droplets = `
  var filmUV: vec2f = vec2f(coachP.x+coachP.z*.68,coachP.y+.38*coachP.z-.34*coachP.x)*54.;
  let drip: f32 = fract(.5+sin(floor(filmUV.x)*75.74)*123.25);
  filmUV.y+=fract(uniforms.carFilm.x*(.18+.38*drip))*uniforms.carFilm.z*step(.73,drip);
  let filmFilter: f32 = 1.-smoothstep(.42,1.52,length(fwidth(filmUV)));
  let cellRain: vec2f = floor(filmUV);
  let scatterRain: vec3f = fract(vec3f(cellRain.xyx)*vec3f(.1031,.1030,.0973));
  let seedRain: vec3f = scatterRain+vec3f(dot(scatterRain,scatterRain.yzx+vec3f(33.33)));
  let jitterRain: vec2f = fract((seedRain.xx+seedRain.yz)*seedRain.zy);
  let dropOffset: vec2f = (fract(filmUV)-vec2f(.17)-.66*jitterRain)*vec2f(1.,.81);
  let dropSize: f32 = .07+.14*jitterRain.x;
  let beadMask: f32 = (1.-smoothstep(dropSize*.5,dropSize+.055,length(dropOffset)))*filmFilter;
  let glintRain: f32 = smoothstep(-.09,.08,dropOffset.y-.45*dropOffset.x);
`;

// Dual wipers projected onto the actual curved windscreen. A blade and the
// water it clears use the same pivot, arc and return stroke. The rear glass
// and side windows only receive the droplets.
export function windshield(base, top) {
  return `
  let spanW: f32 = (coachP.y-${base})/${(top - base).toFixed(3)};
  let windshieldMask: f32 = smoothstep(.24,.4,coachP.x)*(1.-smoothstep(.59,.66,abs(coachP.z)))*step(.0,spanW);
  let phaseW: f32 = fract(uniforms.carFilm.x*.93)*uniforms.carFilm.z;
  let angleW: f32 = .065+1.42*(.5-.5*cos(6.283185*phaseW));
  let bladeDir: vec2f = vec2f(cos(angleW),sin(angleW));
  var bladeMask: f32 = 0.;
  var sweptMask: f32 = 0.;
  for(var wipeIndex:i32=0;wipeIndex<2;wipeIndex++){
    let pivotW: vec2f = vec2f(coachP.z+.62-.565*f32(wipeIndex),spanW*.63-.012);
    let travelW: f32 = dot(pivotW,bladeDir);
    let widthW: f32 = abs(dot(pivotW,vec2f(-bladeDir.y,bladeDir.x)));
    let wipeAngle: f32 = atan2(pivotW.y,pivotW.x+.00001);
    let areaW: f32 = smoothstep(.035,.055,wipeAngle)*(1.-smoothstep(1.48,1.51,wipeAngle))*(1.-smoothstep(.546,.565,length(pivotW)));
    let lastW: f32 = acos(clamp(1.-2.*(wipeAngle-.065)/1.42,-1.,1.))/6.283185;
    let ageW: f32 = min(fract(phaseW-lastW),fract(phaseW+lastW));
    sweptMask=max(sweptMask,areaW*(1.-smoothstep(.08,1.23,ageW)));
    bladeMask=max(bladeMask,step(0.,travelW)*step(travelW,.56)*(1.-smoothstep(.005,.013,widthW)));
  }
  let wiper: f32 = bladeMask*windshieldMask;
  let moisture: f32 = uniforms.carFilm.y*(1.-sweptMask*windshieldMask*uniforms.carFilm.z);
  surfaceAlbedo*=1.-.30*moisture;
  `;
}
