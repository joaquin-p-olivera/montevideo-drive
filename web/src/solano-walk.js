// The footpath at the toe of the embankment is absent from the sidewalk
// export (Mapillary 820028938915701, 296985135317778, 465880997825777).
// Extend only the render buffers. Use existing road-edge samples for the
// front, and the DTM for the rear of the estimated 2.45 m wide strip.
const east = 0.80540968,
  north = 0.59271852;
function local(x, y) {
  x += 33.72234;
  y -= 116.12997;
  return [-north * x + east * y, east * x + north * y];
}
export function solanoWalk(city, ground) {
  const a = city.arrays,
    edge = new Map();
  for (let i = 0; i < a.road_pos.length; i += 3) {
    const x = a.road_pos[i],
      y = a.road_pos[i + 1],
      [s, t] = local(x, y);
    if (s < -96 && s > -187.85 && t > -6.04 && t < -3.91) edge.set(s, [x, y, a.road_pos[i + 2] + 0.13]);
  }
  const stations = [...edge.keys()].sort((a, b) => b - a);
  if (
    !stations.length ||
    stations[0] < -96.2 ||
    stations.at(-1) > -187.6 ||
    stations.some((s, i) => i && stations[i - 1] - s > 2.15)
  )
    return city;
  let start = -1;
  for (let i = 0; i < a.sidewalk_pos.length; i += 3) {
    const [s, t] = local(a.sidewalk_pos[i], a.sidewalk_pos[i + 1]);
    if (t > -8 && t < -3.8 && s < -98 && s > -180) return city;
    if (Math.abs(s + 96.05) < 0.08 && Math.abs(t + 4.51) < 0.08) start = i / 3;
  }
  if (start < 0) return city;
  const walk = [],
    faces = [],
    curbs = [],
    sides = [];
  function vertex(x, y, z) {
    const i = (a.sidewalk_pos.length + walk.length) / 3;
    walk.push(x, y, z);
    return i;
  }
  function curb(p, q) {
    const i = (a.curb_pos.length + curbs.length) / 3;
    curbs.push(p[0], p[1], p[2] - 0.15, q[0], q[1], q[2] - 0.15, ...q, ...p);
    sides.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  let previous;
  for (const s of stations) {
    const p = edge.get(s);
    const x = p[0] - 2.45 * east,
      y = p[1] - 2.45 * north;
    const q = [x, y, Math.max(p[2] + 0.047, ground.heightAt(x, y) + 0.035)];
    const left = previous ? vertex(...p) : start,
      right = vertex(...q);
    if (previous) {
      faces.push(previous.left, left, right, previous.left, right, previous.right);
      curb(previous.p, p);
      curb(q, previous.q);
    }
    previous = { p, q, left, right };
  }
  curb(previous.p, previous.q);
  const arrays = { ...a };
  for (const [key, extra] of Object.entries({
    sidewalk_pos: walk,
    sidewalk_idx: faces,
    curb_pos: curbs,
    curb_idx: sides,
  })) {
    const source = a[key],
      target = new source.constructor(source.length + extra.length);
    target.set(source);
    target.set(extra, source.length);
    arrays[key] = target;
  }
  return { ...city, arrays };
}

// Details on photographed surfaces, expressed in the same local metres.
// 511825273583147, 465880997825777: round and rectangular utility covers.
// 463971901379886: dark curb inlet beside the corner on the east side.
export function solanoFinish(kind) {
  if (!['curb', 'sidewalk', 'road_concrete'].includes(kind)) return '';
  const local = `
    vec2 relSol=eastNorth-vec2(-33.72234,116.12997);
    vec2 st=vec2(dot(relSol,vec2(-.59271852,.80540968)),dot(relSol,vec2(.80540968,.59271852)));
  `;
  if (kind === 'curb')
    return (
      local +
      `
    if(st.x< -100. && st.x> -185. && st.y< -3.6 && st.y> -5.3) {
      float stripe=mod(-st.x,5.);
      if(stripe<2.5) diffuseColor.rgb=mix(diffuseColor.rgb,
        stripe<1.35 ? vec3(.36,.033,.022):vec3(.68,.63,.52),.74-.35*grit);
    }
    if(abs(st.x+73.35)<.72 && abs(st.y-5.3)<.21 && vCurbLevel<.79)
      diffuseColor.rgb*=.048;
  `
    );
  if (kind === 'sidewalk')
    return (
      local +
      `
    if(st.x< -96. && st.x> -188. && st.y< -3.9 && st.y> -8.65)
      diffuseColor.rgb*=vec3(1.3,.75,.62);
    vec2 discPos=st-vec2(-68.2,-5.13);
    vec2 lidPos=st-vec2(-177.1,-5.27);
    vec2 lid=abs(lidPos)-vec2(.32,.29);
    float rim=min(length(discPos)-.292,max(lid.x,lid.y));
    float cover=1.-smoothstep(-.004,.004+footprint*.45,rim);
    float hatch=closeUp*sin(st.x*102.)*sin(st.y*102.);
    float iron=(.047+.024*hatch+.039*grit)*(1.-.8*smoothstep(-.03,-.012,rim));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(1.,.77,.61)*iron,cover);
    roughnessFactor=mix(roughnessFactor,.59,cover);
    relief-=.002*cover;
  `
    );
  return (
    local +
    `
    if(abs(st.x+73.35)<.86 && abs(st.y-5.13)<.45)
      diffuseColor.rgb*=.42+grit*.17;
  `
  );
}
