// Measured in body metres on the two standard Play meshes. Use material
// coordinates so the bands stay with the body while it rolls and pitches.
const boot = `
  let across: f32 = abs(coachP.z);
  let tailMask: f32 = 1.-smoothstep(-2.05,-1.83,coachP.x);
  let returnY: f32 = coachP.y-.702-.044*across*across;
  let splitZ: f32 = across-.533+.12*max(0.,.88-coachP.y);
  let cornerGap: f32 = abs(length(max(vec2f(splitZ,-returnY)+vec2f(.045),vec2f(0.)))-.045);
  let joint: f32 = min(cornerGap,abs(returnY+.016)*1.25);
  let bevel: f32 = 1.-smoothstep(.004,.012,abs(returnY-.011));
  let recess: f32 = 1.-smoothstep(.0015,.006,joint);
  let skirt: f32 = 1.-smoothstep(.27,.48,coachP.y);
  surfaceAlbedo *= 1.+tailMask*(.18*bevel-.69*recess-.34*skirt);
`;

const nose = `
  let widthGT: f32 = abs(coachP.z);
  let fasciaGT: f32 = smoothstep(1.94,2.1,coachP.x);
  let lipGT: f32 = coachP.y-.506-.049*widthGT;
  let gasketGT: f32 = (1.-smoothstep(.004,.019,abs(lipGT)))*smoothstep(.24,.38,widthGT);
  let scoopGT: f32 = max(abs(widthGT-.583+.12*(coachP.y-.356))-.09,abs(coachP.y-.36)-.061);
  let surroundGT: f32 = 1.-smoothstep(.0,.019,scoopGT);
  surfaceAlbedo *= 1.-fasciaGT*(.61*gasketGT+.78*surroundGT);
`;

// Give each optical chamber a separate centre and a dark annulus. Modulate
// lamp emission before tone mapping, leaving clear-coat reflections intact.
const taxiLamp = `
  let lampUV: vec2f = vec2f(abs(coachP.z),coachP.y);
  let bowl: f32 = min(length((lampUV-vec2f(.581,.733))*vec2f(15.,16.)),
                      length((lampUV-vec2f(.706,.748))*vec2f(19.,15.)));
  let bezel: f32 = 1.-smoothstep(.05,.18,abs(bowl-.91));
  let bulb: f32 = 1.-smoothstep(.08,.47,bowl);
  let edgeLens: f32 = smoothstep(.59,.67,coachP.y);
  let cellLight: f32 = mix(.82,.19+.61*bulb+.32*(1.-smoothstep(.48,.94,bowl)),edgeLens);
  finalDiffuse *= 1.-.66*bezel*edgeLens;
  finalEmissive *= cellLight;
  reflector *= 1.-.33*bezel*edgeLens;
`;
const tailLamp = `
  let tailLine: f32 = coachP.y-.062*abs(coachP.z);
  let separator: f32 = 1.-smoothstep(.003,.01,abs(tailLine-.789));
  let outer: f32 = smoothstep(.42,.54,abs(coachP.z));
  finalEmissive *= 1.-outer*(.14+.71*separator);
  finalDiffuse *= 1.-.68*separator*outer;
`;
const gtLamp = `
  let barrel: f32 = length(vec2f(abs(fract((abs(coachP.z)-.362)/.099)-.5)*.099,coachP.y-.562));
  let ringGT: f32 = 1.-smoothstep(.002,.008,abs(barrel-.026));
  finalEmissive *= mix(.76,.32+.6*ringGT,smoothstep(.012,.023,.59-coachP.y));
  reflector *= 1.-.42*(1.-ringGT)*smoothstep(.001,.019,.589-coachP.y)*smoothstep(.48,.53,coachP.y);
`;
export function coachDetail(name) {
  if (name === 'C-Elysée Paint') return boot;
  if (name === 'GT paint') return nose;
  return '';
}
export function chamber(name) {
  if (name === 'C-Elysée Lights') return taxiLamp;
  if (name === 'C-Elysée Tail') return tailLamp;
  if (name === 'GT front') return gtLamp;
  return '';
}

// Two swept, chamfered vanes inside each of the GT's lower intakes.
// Append to the existing trim draw and use the same deformation as the lip.
export function inletVanes(data) {
  const positions = Array.from(data.positions);
  const normals = Array.from(data.normals);
  const colors = Array.from(data.colors);
  const indices = Array.from(data.indices);
  for (const side of [-1, 1]) {
    for (const y of [0.424, 0.455]) {
      for (let i = 0; i <= 10; i++) {
        const z = 0.497 + 0.016 * i;
        const u = z - 0.55;
        const x = 2.203 - 0.3 * u - 0.85 * u * u + 0.18 * (y - 0.424);
        const start = positions.length / 3;
        for (const [dx, dy, ny, tone] of [
          [-0.022, -0.008, -0.83, 0.019],
          [0, -0.003, -0.3, 0.065],
          [0, 0.001, 0.45, 0.125],
          [-0.02, 0.006, 0.97, 0.037],
        ]) {
          positions.push(x + dx, y + dy, side * z);
          const nx = Math.sqrt(1 - ny * ny);
          const nz = side * nx * (0.3 + 1.7 * u);
          const length = Math.hypot(1, nz);
          normals.push(nx / length, ny / length, nz / length);
          colors.push(tone, tone * 1.07, tone * 1.13, 1);
        }
        if (i) for (let k = start; k < start + 3; k++) indices.push(k - 4, k, k + 1, k - 4, k + 1, k - 3);
      }
    }
  }
  Object.assign(data, { positions, normals, colors, indices });
}

// Shape the GT bumper highlight on the existing 35 mm rows. The lip faces
// the sky below the plate recess and rolls into shadow above the diffuser.
// Keep the GLB normals intact so a second assembly starts from the same data.
export function gtBumper(data) {
  const { positions, colors } = data;
  const normals = (data.normals = data.normals.slice());
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    if (x >= -1.89 || y >= 0.65 || normals[i] >= 0) continue;
    const z = positions[i + 2];
    const wrap = Math.min(1, (-x - 1.89) / 0.17) * -normals[i];
    const height = y + 0.021 * z * z;
    const lip = Math.max(0, 1 - Math.abs(height - 0.478) / 0.069);
    const seam = Math.max(0, 1 - Math.abs(height - 0.55) / 0.054);
    const skirt = Math.min(1, Math.max(0, (0.41 - height) / 0.08));
    normals[i + 1] += wrap * (0.46 * lip - 0.21 * seam - 0.18 * skirt);
    const scale = 1 / Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    const shade = 1 + wrap * (0.18 * lip - 0.56 * seam - 0.46 * skirt);
    for (let j = 0; j < 3; j++) {
      normals[i + j] *= scale;
      colors[(i / 3) * 4 + j] *= shade;
    }
  }
}

// The concept's graphite rear apron shares "roof" with the canopy and sills.
// Roll a reflection across the shoulder above the two diffuser cutouts.
// Fade it around the corners and leave the underside and hard returns alone.
export function conceptApron(data) {
  const { positions, colors } = data;
  const normals = (data.normals = data.normals.slice());
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i];
    const y = positions[i + 1];
    if (x >= -1.69 || y >= 0.36 || y <= 0.18 || normals[i] >= -0.65) continue;
    const z = positions[i + 2];
    const wrap = Math.min(1, (-x - 1.69) / 0.13) * Math.min(1, (-normals[i] - 0.65) / 0.28);
    const height = y + 0.09 * z * z;
    const shoulder = Math.max(0, 1 - Math.abs(height - 0.294) / 0.054);
    const undercut = Math.max(0, 1 - Math.abs(height - 0.24) / 0.05);
    normals[i + 1] += wrap * (shoulder * (0.38 - normals[i + 1]) - 0.16 * undercut);
    const scale = 1 / Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    const shade = 1 + wrap * (0.85 * shoulder - 0.46 * undercut);
    for (let j = 0; j < 3; j++) {
      normals[i + j] *= scale;
      colors[(i / 3) * 4 + j] *= shade;
    }
  }
}
