// Procedural facades driven by per-building data (pipeline/facades.py):
//   style  0 house, 1 apartment block, 2 tower (slab bands + glazing), 3 glass curtain wall, 4 glazing behind 3D balconies
//   material 0 plaster, 1 brick, 2 concrete, 3 stone;  facade tint;  floor and ground-floor heights;
//   per wall: 0 back/party wall, 1 street facade, 2 avenue/rambla facade (+4 if the parcel has a shop permit).
// Windows carry frames, sills, roller shutters (persianas), bars on ground floors, balcony railings, shopfronts
// with sign bands, and a bump term so reveals catch light and shadow. Rooms behind the glass use interior mapping.

export const FACADE_VERTEX = /* glsl */ `
attribute float aU;
attribute vec4 aInfo;   // base z, height, seed, tower flag
attribute vec4 aStyle;  // style, material, floor height, ground-floor height
attribute vec4 aCol;    // facade rgb (sRGB), frontage code
varying float vU;
varying float vRel;
varying vec4 vInfo;
varying vec4 vStyle;
varying vec4 vCol;
varying vec3 vFacadePos;
`;

export const FACADE_VERTEX_MAIN = /* glsl */ `
#include <begin_vertex>
#ifdef OFF_PUSH
transformed += normalize(objectNormal) * floor(fract(aInfo.z * 7.31) * 7.0) * 0.03;
#endif
vU = aU; vInfo = aInfo; vStyle = aStyle; vCol = aCol; vRel = position.y - aInfo.x; vFacadePos = position;
`;

export const FACADE_FRAGMENT_PARS = /* glsl */ `
uniform float uNight;
uniform sampler2D uBrick;
uniform sampler2D uBrickNor;
uniform sampler2D uPlasterNor;
varying float vU;
varying float vRel;
varying vec4 vInfo;
varying vec4 vStyle;
varying vec4 vCol;
varying vec3 vFacadePos;
// sin-free hash (Hoskins): the old fract(sin(x) * 43758) amplified the tiny interpolation error of the
// per-building seed into per-pixel noise (dotted windows)
float fHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float band(float x, float a, float b) {
  float w = max(fwidth(x), 1e-4);
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}
// 1 inside [a,b] with soft edges of width e (in the units of x), antialiased
float box1(float x, float a, float b) { return band(x, a, b); }
// Clip the back plane to the mouth of the opening. The outer bars stay
// fixed to the wall while the sash, glass and shutter move together.
float reveal(vec2 p,vec2 size,float aperture,inout vec3 wall,out float light) {
  vec2 gap = min(p,size-p);
  float depth = min(gap.x,gap.y);
  float back = box1(p.x,0.,size.x)*box1(p.y,0.,size.y);
  float jamb = aperture*(1.-back);
  // Sun reaches the sill more easily than the side recess or soffit.
  float under = smoothstep(.0,.15,p.y-size.y);
  float sillBounce = jamb*smoothstep(.0,.09,-p.y);
  wall *= mix(vec3(1.),vec3(1.51,1.44,1.34),sillBounce);
  wall *= 1.-jamb*(.32+.38*under);
  float ao = smoothstep(0.,.19,depth)*smoothstep(0.,.32,size.y-p.y);
  light = mix(1.,.48+.52*ao,aperture);
  // Contact inside the existing opening. Fade narrow grooves before
  // the sash is smaller than a pixel, including at oblique angles.
  float resolved=1.-smoothstep(.027,.11,fwidth(depth));
  float gasket=box1(depth,.062,.086)*resolved;
  float overhang=1.-smoothstep(.035,.29,size.y-p.y);
  light*=1.-aperture*back*(1.-uNight)*(.26*gasket+.23*overhang);
  return aperture*back;
}
float sstrip(float x, float width) {
  float aa = max(.002, fwidth(x));
  return 1. - smoothstep(width - aa, width + aa, abs(x));
}
// Shop interior seen through the glazing (ported from the Solano shop glass): ceiling light strips,
// a lit back wall with pools of light and, in most shops, a nearer layer of display shelves.
float shopLight(vec2 pane, vec2 size, vec3 rayIn, float h) {
  vec2 slope = rayIn.xy / max(rayIn.z, .05);
  vec2 hit = abs(step(vec2(0.), slope) - pane) * size / max(abs(slope), vec2(.00001));
  float depth = min(3.4, min(hit.x, hit.y));
  vec2 p = pane * size + slope * depth;
  float ceiling = step(size.y - .001, p.y);
  float floorHit = 1. - step(.001, p.y);
  float back = step(3.399, depth);
  float edge = min(min(p.x, size.x - p.x), min(p.y, size.y - p.y));
  float light = .11 + .22 * p.y / size.y + .16 * back * smoothstep(0., .45, edge);
  light *= .58 + .42 * smoothstep(0., .5, depth);
  light += ceiling * (sstrip(depth - .7, .045) + sstrip(depth - 2.6, .045)) * 3.;
  light += floorHit * .08;
  vec2 wall = p / size;
  float pool = sin(3.14159 * wall.x * ceil(size.x * .65));
  light *= 1. - .66 * back * (1. - pool * pool * wall.y);
  light += back * .45 * pow(abs(pool), 6.) * smoothstep(.46, 1., wall.y);
  light *= 1. - .7 * back * sstrip(p.y - .1, .08);
  vec2 front = pane * size + slope * .48;
  float shelf = sstrip(front.y - .64, .026) + sstrip(front.y - 1.05, .026);
  float rim = sstrip(front.y - 1.21, .018);
  float visible = step(.35, fract(h * 5.3)) * smoothstep(.48, .52, depth);
  light = mix(light, .08 + .13 * front.y + .7 * shelf, visible * (1. - smoothstep(1.17, 1.22, front.y)));
  float cell = floor(front.x * 5.);
  float variation = fract(sin(cell * 37.2 + h * 11.0) * 164.3);
  float profile = .09 + .13 * variation;
  float row = mod(front.y - .64, .41);
  float mask = smoothstep(.03, .06, row) * (1. - smoothstep(profile, profile + .03, row));
  mask *= 1. - smoothstep(.34, .49, abs(fract(front.x * 5.) - .5));
  light *= 1. - .88 * visible * mask * step(.64, front.y) * step(front.y, 1.2);
  light += visible * (rim + .12 * sstrip(front.y - .88, .19));
  return light;
}
// colour of the goods on the display shelves (same cells as the silhouettes in shopLight)
vec3 shopGoods(vec2 pane, vec2 size, vec3 rayIn, float h) {
  vec2 slope = rayIn.xy / max(rayIn.z, .05);
  vec2 front = pane * size + slope * .48;
  float cell = floor(front.x * 5.) + 17.0 * floor((front.y - .64) / .41);
  float v = fract(sin(cell * 37.2 + h * 11.0) * 164.3);
  vec3 c = 0.55 + 0.45 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + v));
  float onShelf = step(.35, fract(h * 5.3)) * step(.64, front.y) * step(front.y, 1.2);
  return mix(vec3(1.0), c, onShelf * 0.75);
}
vec3 roomColor(vec2 cell, vec3 dims, vec3 r, float h) {
  vec3 d = r / dims;
  d.z = max(d.z, 1e-3);
  float tx = d.x > 0.0 ? (1.0 - cell.x) / max(d.x, 1e-4) : cell.x / max(-d.x, 1e-4);
  float ty = d.y > 0.0 ? (1.0 - cell.y) / max(d.y, 1e-4) : cell.y / max(-d.y, 1e-4);
  float tz = 1.0 / d.z;
  float t = min(min(tx, ty), tz);
  vec3 p = vec3(cell, 0.0) + d * t;
  vec3 wallC = mix(vec3(0.62, 0.58, 0.52), vec3(0.50, 0.56, 0.60), step(0.5, h)) * (0.8 + 0.4 * fract(h * 7.3));
  vec3 c;
  if (t == tz) c = wallC * (0.75 + 0.25 * p.y);
  else if (t == ty && d.y < 0.0) c = vec3(0.32, 0.22, 0.15) * (0.6 + 0.4 * p.z);
  else if (t == ty) c = vec3(0.85, 0.84, 0.80);
  else c = wallC * 0.78;
  if (t == tz && p.y < 0.45 && abs(p.x - 0.5) < 0.3 + 0.1 * fract(h * 3.1)) c *= 0.45;
  return c * mix(1.0, 0.5, clamp(p.z, 0.0, 1.0));
}
float facadeWin;     // 0..1 glass coverage (for emissive at night)
vec2 facadeCell;
vec3 facadeRoom;
float facadeShop;
float facadeGlass;   // 1 on curtain-wall towers (style 3)
float facadeWall;    // 0..1 opaque wall share (for the masonry normal map)
float facadeMat;     // material id of the wall
float facadeTexFade; // texture detail fade with distance
float facadeFacing;  // how squarely the view meets the wall (shop interiors)
float facadeH;       // relief height (m) for the bump term: wall 0, reveals/glass negative, sills/slabs positive
float facadeDetail;
`;

export const FACADE_FRAGMENT_MAIN = /* glsl */ `
#include <metalnessmap_fragment>
{
  float seed = floor(vInfo.z * 4096.0 + 0.5) / 4096.0;   // varyings of a constant still wobble by an ulp
  float topRel = vInfo.y;
  int style = int(vStyle.x + 0.5);
  int mat = int(vStyle.y + 0.5);
  float fh = max(vStyle.z, 2.5);
  float gh = max(vStyle.w, 2.8);
  // A constant 4 can interpolate just below 4. mod() would then turn
  // individual party-wall pixels into lit shopfronts on permitted lots.
  float code = floor(vCol.w + 0.5);
  float front = mod(code, 4.0);
  bool shopPermit = code >= 3.5;
  vec3 plaster = diffuseColor.rgb;
  float lumDetail = dot(plaster, vec3(0.2126, 0.7152, 0.0722)) / 0.105;
  float dist = length(vViewPosition);
  float coatRoughness=0.;
  #ifdef MINERAL_SCAN
    vec2 mineral=mineralGrain(vMapUv*2.,dist);
  #endif
  float texFade = clamp(1.0 - dist / 220.0, 0.0, 1.0);
  vec3 wallCol = pow(vCol.rgb, vec3(2.2));
  if (mat == 1) {
    vec3 brick = firedBrick(wallCol,texture2D(uBrick,vMapUv).rgb);
    wallCol = mix(wallCol * 0.9, brick, texFade);
  } else if (mat == 2) {
    wallCol *= mix(1.0, lumDetail, 0.65 * texFade);
    wallCol *= 1.0 - 0.06 * band(fract(vRel / 1.2), 0.0, 0.02) * texFade; // formwork joints
  } else {
    wallCol *= mix(1.0, lumDetail, 0.45 * texFade);
  }
  #ifdef MINERAL_SCAN
    if(mat!=1) {
      coatRoughness=mineralCoat(wallCol,mineral,mat==0?.06:1.,vRel);
    }
  #endif
  float rel = vRel;
  facadeWin = 0.0; facadeShop = 0.0; facadeH = 0.0; facadeGlass = 0.0;
  float hide3 = 0.0;   // share of a tower opening hidden by the balconies (style 3)
  vec3 frameCol = vec3(0.85);
  vec3 glassTint = vec3(0.025, 0.035, 0.045);
  float glassRough = 0.08, glassMetal = 0.0;
  float shutter = 0.0;      // roller shutter coverage at this fragment
  float bars = 0.0;         // window bars / balcony railing
  float frame = 0.0;
  vec2 roomCell = vec2(0.5);
  vec3 roomDims = vec3(3.0, 3.0, 4.0);
  float detail = 1.0;
  // per-wall offset so windows don't line up across the whole city
  float u = vU + seed * 7.0;
  vec3 rayV = normalize(-vViewPosition);
  vec3 nV = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec3 tV = cross(upV, nV);
  tV *= inversesqrt(max(.0001,dot(tV,tV)));
  vec3 rayW = vec3(dot(rayV, tV), dot(rayV, upV), dot(rayV, -nV));
  // Project onto the glazing behind the opening. Stop at grazing angles
  // and fade before the shift becomes smaller than a pixel.
  vec2 recess = .14*rayW.xy/max(.18,rayW.z)*(1.-smoothstep(38.,95.,dist));
  float revealLight = 1.;
  float sashAO=0., railHighlight=0.;
  float shutterGuide=0., shutterSeal=0., ledgeShade=0.;
  bool parapet = rel > topRel - 0.9;

  if (rel < gh && !parapet) {
    // ---------------- ground floor ----------------
    bool shop = (front > 1.5 && style >= 1) || (shopPermit && front > 0.5);
    if (shop) {
      float sp = 4.5, x = u / sp, cell = floor(x), fx = fract(x);
      float h = fHash(vec2(cell, seed * 13.0));
      float signTop = gh - 0.15, signBot = gh - 0.85;
      facadeShop = 1.0;
      float glass = box1(fx, 0.06, 0.94) * box1(rel, 0.35, signBot - 0.12);
      // Confine the shop frame to the opening, keeping the masonry
      // between adjoining bays. The lower rail follows the plinth.
      float jambs = 1.0 - box1(fx, .076, .924);
      float rails = 1.0 - box1(rel, .42, signBot-.19);
      frame = glass * max(max(jambs, rails),box1(fx,.492,.508));
      if (h > 0.78) { shutter = glass; }             // closed metal shutter (cortina)
      facadeWin = glass * (1.0 - shutter);
      // sign boards: mostly light with a muted brand color, not every bay has one
      vec3 signCol = mix(vec3(0.88, 0.86, 0.82), vec3(fract(h * 3.7), fract(h * 7.1), fract(h * 11.3)) * 0.8 + 0.1, step(0.55, fract(h * 2.3)) * 0.7);
      float sign = box1(rel, signBot, signTop) * box1(fx, 0.04, 0.96) * step(0.3, fract(h * 5.9));
      wallCol = mix(wallCol * 0.8, pow(signCol, vec3(2.2)) * 0.8, sign);
      frameCol = vec3(0.18, 0.19, 0.2);
      facadeCell = vec2(cell, -1.0);
      // pane coordinates over the glazed opening itself (0.06..0.94 of the bay, 0.35 m up to the sign)
      roomCell = vec2((fx - 0.06) / 0.88, (rel - 0.35) / max(signBot - 0.47, 0.5));
      roomDims = vec3(sp * 0.88, max(signBot - 0.47, 0.5), 3.4);
      facadeH = -.12 * glass + .11 * frame + .04 * sign;
      wallCol *= 1.0 - .23 * box1(rel,signBot-.12,signBot) * box1(fx,.04,.96);
      detail = clamp(1.0 - fwidth(x) * 3.0, 0.0, 1.0);
      // Thin rolled edges vanish as the slat pitch becomes subpixel.
      float pitch = rel * 10.0;
      float rib = (1.0 - smoothstep(.12,.5,fwidth(pitch))) * cos(6.283185 * pitch);
      wallCol = mix(wallCol, vec3(.38,.39,.40) * (.94 + .13 * rib),shutter);
      facadeH += shutter * (.09 + .006 * rib);
    } else if (front > 0.5) {
      // street-facing ground floor: base cladding, windows with bars (houses) or a glazed lobby (blocks)
      float zocalo = 1.0 - step(0.9, rel);
      wallCol *= mix(1.0, 0.72, zocalo);
      facadeH = 0.03 * zocalo;
      float sp = style == 0 ? 3.4 : 5.0;
      float x = u / sp, cell = floor(x), fx = fract(x);
      float h = fHash(vec2(cell, seed * 5.0 + 1.0));
      float ww = style == 0 ? 0.20 : 0.12;
      float top = min(gh-.5,2.45);
      float mouth = box1(fx,ww,1.-ww)*box1(rel,.95,top)*step(.25,h);
      vec2 size = vec2(sp*(1.-2.*ww),top-.95);
      vec2 p = vec2((fx-ww)*sp,rel-.95)+recess;
      float glass = reveal(p,size,mouth,wallCol,revealLight);
      float sash = box1(p.x,.065,size.x-.065)*box1(p.y,.06,size.y-.06);
      frame = glass*(1.-sash);
      if (style == 0) bars = mouth * band(fract(fx * sp / 0.13), 0.0, 0.18) * (1.0 - smoothstep(0.08, 0.25, fwidth(fx * sp / 0.13)));
      shutter = style == 0 && h > .55 ? glass * box1(p.y,size.y-(h-.55)*3.,size.y) : 0.;
      frame = max(frame,glass*(1.-shutter)*box1(p.x,.5*size.x-.028,.5*size.x+.028));
      facadeWin = glass * (1.0 - shutter);
      facadeCell = vec2(cell, -2.0);
      roomCell = p/size;
      roomDims = vec3(size, 4.0);
      facadeH += -.12*glass + .045*frame + .06*bars;
      detail = clamp(1.0 - fwidth(x) * 3.0, 0.0, 1.0);
    }
  } else if (!parapet) {
    // ---------------- upper floors ----------------
    float r = (rel - gh) / fh, floorI = floor(r), fy = fract(r);
    if (style == 4) {
      // The real slab and railing cast their own shadows. Register sliding
      // glass doors to the same storey datum as the instanced decks.
      float x = u/1.36;
      float pane = box1(fract(x),.026,.974)*box1(fy,.045,.895);
      float shade = .55+.45*smoothstep(.0,.34,1.-fy);
      wallCol = vec3(.023,.024,.03);
      facadeGlass = 1.;
      facadeCell = vec2(floor(x*.5),floorI);
      facadeWin = pane;
      frame = 1.-pane;
      frameCol = vec3(.15,.16,.19);
      glassTint = vec3(.036,.061,.092)*shade;
      glassRough = .14;
      glassMetal = .24;
      roomCell = vec2(fract(x*.5),fy);
      roomDims = vec3(2.72,fh,5.);
      detail = 1.-smoothstep(.14,.6,fwidth(x));
    } else if (style == 3) {
      // the tall residential towers (Diamantis and their neighbours on Rivera and the Rambla)
      // Floors from the absolute height: the LoD2 tower is split into parts with different bases, and a
      // per-part grid staggered the lit windows from one facet to the next.
      r = (vRel + vInfo.x) / fh; floorI = floor(r); fy = fract(r);
      facadeGlass = 1.0;
      // Mapillary 2026 along Rivera and the Rambla: these are residential towers, not curtain walls. Every
      // floor shows a thick cream concrete slab edge, a pale green-grey glass balustrade above it and dark
      // framed glazing set back behind, with a cream pier every ~6 m; seen from the street the tower reads as
      // warm light stone banded with dark, not as blue glass.
      float x = u / 1.5;
      float mull = 1.0 - box1(fract(x), 0.02, 0.98);
      float slab = 1.0 - box1(fy, 0.0, 0.84);
      float balus = box1(fy, 0.0, 0.34);
      float pier = 1.0 - box1(fract(u / 6.0), 0.035, 0.965);
      // The glazing sits ~2 m behind the balcony edge (deep terraces). Seen from the street, from below, the slab above hides
      // the top of each opening behind its shaded underside (from above, the balustrade hides the bottom): the
      // photos show the towers as cream and dark bands rather than glass.
      float slabUnder = 0.0;
      {
        vec3 rV = normalize(vViewPosition);   // fragment to camera
        vec3 nB = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 upB = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
        float into = max(dot(rV, nB), 0.06);
        float upc = dot(rV, upB);
        float hideV = clamp(2.0 * abs(upc) / into / (fh * 0.84), 0.0, 1.0);
        // (derivatives inside box1 must not sit in a branch: evaluate both, then pick)
        float underBox = box1(fy, 0.84 * (1.0 - hideV), 0.84), overBox = box1(fy, 0.0, 0.84 * hideV);
        float below = step(upc, 0.0);
        float under = below * underBox;          // camera below: the underside of the slab above
        float over = (1.0 - below) * overBox;    // camera above: slab top and balustrade
        balus = max(balus, over);
        slabUnder = under * (1.0 - slab);
        hide3 = hideV;
      }
      // the balustrade is frosted / tinted glass seen against the terrace: it reads as a pale grey-green band,
      // not as a window that mirrors the sky
      float rail = balus * (1.0 - slab) * (1.0 - slabUnder);
      facadeWin = (1.0 - slab) * (1.0 - pier) * (1.0 - mull) * (1.0 - slabUnder) * (1.0 - rail);
      vec3 cream = pow(vec3(0.86, 0.84, 0.78), vec3(2.2)) * mix(1.0, lumDetail, 0.25 * texFade);
      wallCol = mix(pow(vec3(0.32, 0.32, 0.31), vec3(2.2)), cream, max(slab, pier));
      wallCol = mix(wallCol, cream * 0.42, slabUnder);   // the shaded underside of the balcony above
      wallCol = mix(wallCol, pow(vec3(0.60, 0.66, 0.64), vec3(2.2)), rail);
      glassTint = mix(pow(vec3(0.16, 0.17, 0.17), vec3(2.2)), pow(vec3(0.50, 0.57, 0.55), vec3(2.2)), balus);
      // residential glazing behind balconies reflects little sky; softer at night (the moon highlight bloomed)
      glassRough = mix(0.22, 0.3, uNight); glassMetal = mix(0.12, 0.2, balus);
      // Lit flats come from a 3.2 m world grid, not from the wall's own u: the LiDAR tower is a zigzag of
      // narrow facets, and per-facet cells lit one sliver of each facet at random.
      facadeCell = vec2(floor(vFacadePos.x / 3.2) + 137.0 * floorI, floor(vFacadePos.z / 3.2) - 71.0 * floorI);
      roomCell = vec2(fract(x * 0.5), fy / 0.88);
      roomDims = vec3(3.0, fh, 6.0);
      facadeH = 0.09 * slab + 0.03 * pier + 0.02 * mull - 0.03 * (1.0 - balus) * (1.0 - slab);
      detail = clamp(1.0 - max(fwidth(x), fwidth(r)) * 2.5, 0.0, 1.0);
    } else if (style == 2 && front > 0.5) {
      // tower street faces (the rambla towers): white balcony slab edge every floor, glass balustrade,
      // glazed bays between white piers
      float slab = 1.0 - box1(fy, 0.10, 1.0);
      float x = u / 3.3, fx = fract(x);
      float pier = 1.0 - box1(fx, 0.09, 0.91);
      float glazing = (1.0 - slab) * (1.0 - pier) * box1(fy, 0.10, 0.93);
      float mull = glazing * (1.0 - box1(fract(fx * 2.0), 0.03, 0.97));
      float balus = (1.0 - slab) * box1(fy, 0.10, 0.10 + 1.0 / fh);
      facadeWin = glazing * (1.0 - mull);
      // the slab edges and piers carry the tower's own finish (measured in street photos where seen: white,
      // cream, peach or brick along the rambla), no longer one white for all
      vec3 white = wallCol;
      wallCol = mix(white * 0.92, white, slab);
      wallCol = mix(wallCol, vec3(0.55, 0.57, 0.58), mull);
      // Mapillary: the bays behind the balconies read dark grey from the street, not as mirrors of the sky
      glassTint = vec3(0.035, 0.045, 0.05);
      glassRough = 0.2; glassMetal = 0.14;
      facadeCell = vec2(floor(x), floorI);
      roomCell = vec2((fx - 0.09) / 0.82, (fy - 0.10) / 0.83);
      roomDims = vec3(2.7, fh, 5.0);
      facadeH = 0.12 * slab - 0.10 * glazing + 0.03 * balus;
      frame = 0.0;
      bars = 0.0;
      detail = clamp(1.0 - max(fwidth(x), fwidth(r)) * 2.5, 0.0, 1.0);
      // light green-gray glass balustrade over the lower part of each bay
      wallCol = mix(wallCol, vec3(0.30, 0.38, 0.38), balus * 0.6);
      facadeWin *= 1.0 - 0.6 * balus;
    } else {
      // punched windows: houses, apartment blocks, tower side walls
      bool house = style == 0;
      float sp = house ? 3.4 : (style == 2 ? 2.6 : 3.0);
      float x = u / sp, cell = floor(x), fx = fract(x);
      float h = fHash(vec2(cell, floorI + seed * 31.0));
      float hc = fHash(vec2(cell, seed * 17.0));             // per column: balcony door or window
      bool door = !house && front > 0.5 && hc > 0.45;        // balcony doors on street faces of blocks
      float halfW = house ? 0.20 : (door ? 0.24 : 0.25);
      float wy0 = door ? 0.03 : 0.30, wy1 = 0.82;
      float open = box1(fx, halfW, 1.0 - halfW) * box1(fy, wy0, wy1);
      float hasWin = ((front < .5 && h < .55) || (house && h < .12)) ? 0.0 : 1.0;
      open *= hasWin;
      vec2 size = vec2(sp*(1.-2.*halfW),fh*(wy1-wy0));
      vec2 p = vec2((fx-halfW)*sp,(fy-wy0)*fh)+recess;
      float back = reveal(p,size,open,wallCol,revealLight);
      float inner = back*box1(p.x,.076,size.x-.076)*box1(p.y,.079,size.y-.063);
      frame = back*(1.-inner);
      // plaster surround around house windows (a raised, lighter band), common on older Montevideo houses
      float surround = 0.0;
      if (house) {
        float outer = box1(fx, halfW - 0.045, 1.0 - halfW + 0.045) * box1(fy, wy0 - 0.06, wy1 + 0.05);
        surround = outer * (1.0 - box1(fx, halfW, 1.0 - halfW) * box1(fy, wy0, wy1)) * hasWin * step(0.25, fHash(vec2(seed, 41.0)));
        wallCol *= 1.0 + 0.10 * surround;
      }
      // A sill and centre rail only belong to an existing opening.
      // The overlapping leaves sit on a track in front of the glazing.
      // A second plane keeps the meeting rail separate at oblique angles.
      vec2 track=p-.29*recess;
      float mid=track.x-size.x*.5;
      float centreRail = inner*box1(mid,-.031,.031);
      float resolved=1.-smoothstep(.015,.071,fwidth(mid));
      railHighlight=centreRail*box1(mid,-.031,-.012)*resolved;
      sashAO=inner*box1(mid,.031,.066)*resolved;
      // roller shutter (persiana) lowered from the top by a per-window amount
      float sh = fract(h * 5.3);
      float shutLevel = wy1 - (wy1 - wy0) * (sh < 0.35 ? 0.0 : (sh < 0.75 ? 0.25 + 0.4 * fract(h * 9.1) : 1.0));
      shutter = inner * box1(track.y,(shutLevel-wy0)*fh,size.y);
      // Project the edge of the bottom rail onto the glass, leaving
      // transparent panes below it. The guides sit inside the jamb.
      float bottom=(shutLevel-wy0)*fh;
      float lowered=step(.001,size.y-bottom);
      float seal=inner*lowered*box1(track.y,bottom,bottom+.052);
      shutterSeal=seal;
      shutterGuide=back*(1.-box1(track.x,.098,size.x-.098))*box1(track.x,.054,size.x-.054);
      revealLight*=1.-.31*sashAO*(1.-shutter);
      frame = max(shutterGuide,max(frame,centreRail*(1.-shutter)));
      revealLight*=1.-.38*inner*lowered*(1.-shutter)*(1.-smoothstep(.0,.16,bottom-track.y));
      // balcony railing on balcony doors: dark bars up to 1 m
      if (door) {
        float railTop = wy0 + 1.0 / fh;
        float fine = 1.0 - smoothstep(0.08, 0.25, fwidth(fx * sp / 0.12));
        bars = open * box1(fy, wy0, railTop) * (band(fract(fx * sp / 0.12), 0.0, 0.25) * fine + 0.35 * (1.0 - fine) + box1(fy, railTop - 0.03, railTop));
      }
      facadeWin = inner * (1.0 - shutter);
      // sill under windows, lintel shadow above
      float sill = box1(fy, wy0 - 0.045, wy0) * box1(fx, halfW - 0.05, 1.0 - halfW + 0.05) * (door ? 0.0 : 1.0);
      sill *= hasWin;
      wallCol *= 1.0 + .15*sill - .13*box1(fy,wy0-.073,wy0-.045)
        * box1(fx,halfW-.05,1.0-halfW+.05) * (door ? 0.0 : hasWin);
      // The underside of a projecting sill shades the wall. Runoff
      // accumulates along the two drip edges rather than across a storey.
      float drop=(wy0-fy)*fh;
      float edgeDist=abs(abs(fx-.5)-(.55-halfW))*sp;
      float lip=hasWin*(door ? 0. : 1.)*box1(fx,halfW-.05,1.-halfW+.05);
      ledgeShade=lip*smoothstep(.10,.16,drop)*(1.-smoothstep(.16,.37,drop));
      wallCol*=1.-.31*ledgeShade-.19*hasWin*(door ? 0. : 1.)*
        (1.-smoothstep(.02,.095,edgeDist))*smoothstep(.10,.18,drop)*(1.-smoothstep(.18,.36+.36*h,drop));
      // slab band on apartment blocks
      if (!house) wallCol *= 1.0 + 0.08 * (1.0 - box1(fy, 0.0, 0.94)) * step(0.5, front);
      facadeCell = vec2(cell, floorI);
      roomCell = p/size;
      roomDims = vec3(size,4.0);
      facadeH = .055*shutter+.033*seal+.028*shutterGuide-0.14 * inner + 0.04 * frame + 0.05 * sill + 0.06 * bars + 0.03 * surround;
      detail = clamp(1.0 - max(fwidth(x), fwidth(r)) * 2.5, 0.0, 1.0);
      frameCol = house ? (fHash(vec2(seed, 3.0)) > 0.5 ? vec3(0.92) : vec3(0.32, 0.22, 0.14)) : vec3(0.75, 0.76, 0.77);
    }
  } else {
    // parapet with a cornice line
    float cornice = box1(rel, topRel - 0.9, topRel - 0.75);
    wallCol *= 1.0 + 0.12 * cornice;
    facadeH = 0.06 * cornice;
  }
#ifdef OFF_DETAILONE
  detail = 1.0;
#endif
  // Opaque frames must not reflect or emit as glass after sunset.
  facadeWin *= 1.0 - clamp(frame,0.0,1.0);
  facadeDetail = detail;
  // average appearance when the pattern is too small on screen to resolve
  float avgCov = style == 4 ? .72 : style == 3 ? 0.36 * (1.0 - 0.85 * hide3) : (style == 2 && front > 0.5 ? 0.45 : (rel < gh ? 0.2 : 0.3));
  float glassAmt = mix(avgCov * (parapet ? 0.0 : 1.0), facadeWin, detail);
  facadeWall = 1.0 - glassAmt; facadeMat = float(mat); facadeTexFade = texFade;
  shutter *= detail; frame *= detail; bars *= detail;
#ifdef OFF_BARS
  bars = 0.0;
#endif
#ifdef OFF_SHUTTER
  shutter = 0.0;
#endif
#ifdef OFF_FRAME
  frame = 0.0;
#endif
  // weathering: darker near the ground, streaks below windows
  wallCol *= mix(0.6, 1.0, smoothstep(0.0, 1.0, rel));
  // Break up repeated courses without horizontal stripes every two metres.
  float runoff = texture2D(map,vMapUv*vec2(2.7,.19)).r;
  wallCol *= mix(1.,clamp(.87+1.04*runoff,.86,1.14),texFade);
  // Runoff starts at the coping and follows the wall. Keep existing
  // party walls opaque and do not add openings to surveyed frontage.
  float roofDrop=max(topRel-rel,0.);
  float streak=smoothstep(.04,.23,runoff);
  float drip=(1.-smoothstep(0.,.25+1.75*streak,roofDrop))*(.09+.19*streak);
  float cap=1.-smoothstep(.02,.17,roofDrop);
  // Coping courses and a narrow shadow on the parapet. Only the
  // measured roof chord drives this line, including pitched walls.
  float topEdge=box1(roofDrop,.01,.095)*texFade;
  float shadowLine=box1(roofDrop,.095,.18)*texFade;
  wallCol*=1.-texFade*(drip+.14*cap)+.30*topEdge-.21*shadowLine;
  facadeH+=.046*topEdge;
  // Preserve the assigned colour. Reuse the scan at a larger scale
  // to vary the absorption of pale render, especially on blind walls.
  float patchTone=texture2D(map,vMapUv*vec2(.32,.51)).r;
  if(front<.5) wallCol*=mix(1.,clamp(.86+1.4*patchTone,.78,1.19),texFade*.78);
  if(mat==0 || mat==2) {
    float lime=smoothstep(.48,.89,min(vCol.r,min(vCol.g,vCol.b)));
    float daylightFinish=texFade*(1.-uNight)*(.35+.65*lime);
    float porous=1.-smoothstep(.04,.18,patchTone+.019*(lumDetail-1.));
    float wash=smoothstep(.066,.21,runoff)*(.33+.67*porous);
    float chalk=clamp(lumDetail-1.,-.54,.48);
    float bare=front<.5 ? 1. : .57;
    float dampBase=1.-smoothstep(.07,.43+.53*porous+.34*wash,rel);
    float trail=1.-smoothstep(.16,1.2+3.7*wash,roofDrop);
    float dirt=.105*lime+.22*porous*bare+.34*wash*trail+.36*dampBase;
    wallCol*=1.+daylightFinish*(.28*chalk-vec3(.93,.99,1.09)*dirt);
    facadeH+=daylightFinish*(.002*chalk-.007*porous);
  }
  float pitch = rel*15.;
  float slat = cos(6.283185*pitch)*(1.-smoothstep(.26,.78,fwidth(pitch)));
  float h1 = fHash(facadeCell + seed * 97.0);
  facadeRoom = vec3(0.04);
  vec3 glass = glassTint * (0.7 + 0.6 * h1);
  float roomFade = detail * (1.0 - smoothstep(60.0, 140.0, dist));
#ifdef OFF_ROOM
  roomFade = 0.0;
#endif
  facadeFacing = smoothstep(0.08, 0.8, rayW.z);
  if (roomFade > 0.05 && rayW.z > 0.0) {
    if (facadeShop > 0.5) {
      // lit shop interior: emitted (see FACADE_EMISSIVE); the pane itself stays dark and glossy
      vec3 tint = h1 < 0.5 ? vec3(1.0, 0.93, 0.80) : (h1 < 0.8 ? vec3(0.92, 0.95, 1.0) : vec3(1.0, 0.85, 0.62));
      vec2 pane = clamp(roomCell, 0.0, 1.0);
      facadeRoom = tint * shopGoods(pane, roomDims.xy, rayW, h1) * shopLight(pane, roomDims.xy, rayW, h1) * roomFade;
      glass = mix(glass, vec3(0.02, 0.025, 0.03), roomFade);
    } else {
      facadeRoom = roomColor(clamp(roomCell, 0.0, 1.0), roomDims, rayW, h1);
      glass = mix(glass, style >= 3 ? mix(glassTint, facadeRoom * 0.6, 0.35) : facadeRoom * (style == 2 ? 0.45 : 0.55), roomFade);
    }
  } else if (facadeShop > 0.5) {
    facadeRoom = vec3(0.12, 0.11, 0.09);   // distant shops: an even warm glow
  }
  vec3 shutterCol = fHash(vec2(seed, 9.0)) > 0.4 ? vec3(0.80, 0.78, 0.72) : vec3(0.45, 0.33, 0.22);
  shutterCol = pow(shutterCol, vec3(2.2));
  // Diffuse contact in recessed panes. Width is in metres and the
  // effect fades out when the jamb is narrower than a screen pixel.
  vec2 margin=min(roomCell,1.-roomCell)*roomDims.xy;
  float contact=1.-smoothstep(.015,.16,min(margin.x,margin.y));
  float seat=roomFade*(1.-smoothstep(.04,.16,fwidth(vRel)));
  float cove=1.-smoothstep(.0,.45,(1.-roomCell.y)*roomDims.y);
  float dust=1.-smoothstep(.0,.11,roomCell.y*roomDims.y);
  glass*=1.-seat*(.32*contact+.26*cove);
  glass=mix(glass,vec3(.091,.079,.056),.24*seat*dust);
  glassRough+=seat*(.045*contact+.028*h1+.135*dust);
  float damp=facadeShop>.5 && rel<gh ? 0. : dampFinish(wallCol,vFacadePos,rel,mat==1?1.:.77);
  vec3 col = mix(wallCol, glass, glassAmt);
  col = mix(col, shutterCol*(.94+.095*slat), shutter * (facadeShop > 0.5 ? 0.0 : 1.0));
  col = mix(col, pow(frameCol, vec3(2.2)) * 0.9, frame);
  col=mix(col,vec3(.087,.08,.072),detail*(.68*shutterSeal+.53*shutterGuide));
  col *= mix(1.,revealLight,detail);
  col += vec3(.12,.115,.102)*detail*railHighlight*(1.-shutter);
  col = mix(col, vec3(0.03), clamp(bars, 0.0, 1.0));
  diffuseColor.rgb = col;
  float grain=texFade*(clamp(lumDetail,.4,1.6)-1.);
  float masonry=(mat==1?.91:mat==2?.79:.85)-.22*damp+.11*grain+.065*texFade*(streak-.5);
  float enamel=.45+.12*seed+.08*grain;
  roughnessFactor = mix(mix(masonry+coatRoughness,enamel,frame), glassRough, glassAmt);
  metalnessFactor = mix(0.0, glassMetal, glassAmt) + 0.4 * bars;
  facadeWin = glassAmt;
#ifdef OFF_DBGRAW
  diffuseColor.rgb = vec3(facadeWin, shutter, bars); roughnessFactor = 1.0; metalnessFactor = 0.0;
#endif
#ifdef OFF_DBGUV
  diffuseColor.rgb = vec3(fract(vU), fract(vRel), front * 0.5); roughnessFactor = 1.0; metalnessFactor = 0.0;
#endif
#ifdef OFF_DBGDETAIL
  diffuseColor.rgb = vec3(detail); roughnessFactor = 1.0; metalnessFactor = 0.0;
#endif
#ifdef OFF_DBGWIN
  diffuseColor.rgb = vec3(facadeWin, front / 2.0, 0.0); roughnessFactor = 1.0; metalnessFactor = 0.0;
#endif
#ifdef FACADE_DEBUG
  diffuseColor.rgb = vec3(float(style) / 3.0, front / 2.0, float(mat) / 3.0); roughnessFactor = 1.0; metalnessFactor = 0.0;
#endif
}
`;

// relief: tilt the normal by the screen-space gradient of the facade height so reveals, sills and slabs are shaded
export const FACADE_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  float k = facadeDetail * facadeDetail * (1.0 - smoothstep(25.0, 70.0, length(vViewPosition)));
#ifdef OFF_BUMP
  k = 0.0;
#endif
  if (k > 0.01) {
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    vec3 R1 = cross(sy, normal), R2 = cross(normal, sx);
    float det = dot(sx, R1);
    vec2 dH = vec2(dFdx(facadeH), dFdy(facadeH)) * k;
    vec3 grad = sign(det) * (dH.x * R1 + dH.y * R2);
    normal = normalize(abs(det) * normal - grad);
  }
  // masonry relief from the plaster / brick normal maps, faded with distance, walls only
  float kt = facadeWall * facadeTexFade;
#ifdef OFF_BUMP
  kt = 0.0;
#endif
  if (kt > 0.02) {
    vec3 upT = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
    vec3 T = cross(upT, normal);
    if (dot(T, T) > 0.01) {
      T = normalize(T);
      vec3 B = cross(normal, T);
      bool brickWall = facadeMat > 0.5 && facadeMat < 1.5;
      vec3 tn = (brickWall ? texture2D(uBrickNor, vMapUv).xyz : texture2D(uPlasterNor, vMapUv * 1.6).xyz) * 2.0 - 1.0;
      normal = normalize(normal + (T * tn.x + B * tn.y) * (brickWall ? 0.9 : 0.45) * kt);
    }
  }
}
`;

export const FACADE_EMISSIVE = /* glsl */ `
#include <emissivemap_fragment>
{
  float h2 = fHash(facadeCell * 1.37 + floor(vInfo.z * 4096.0 + 0.5) / 4096.0 * 53.0);
  float litProb = facadeGlass > 0.5 ? 0.21 : 0.26;
  float lit = step(1.0 - litProb, h2) * facadeWin * uNight;
  vec3 warm = mix(vec3(1.0, 0.72, 0.42), vec3(0.85, 0.9, 1.0), step(0.8, fHash(facadeCell + 7.0)));
  if (facadeShop > 0.5) {
    // shops are lit by day too; at night a few stay dark (closed without shutter)
    float open = step(0.15, fract(h2 * 7.0));
    totalEmissiveRadiance += facadeRoom * facadeWin * facadeFacing * mix(0.55, 1.25 * open, uNight);
  } else if (facadeGlass > 0.5) {
    // Behind tinted curtain-wall glass a lit flat reads as a soft, even glow (curtains, ceiling light),
    // not a box-shaped room: flatten the interior map, dim it through the tint, keep slabs dark.
    vec3 tone = mix(vec3(1.0, 0.74, 0.46), vec3(0.95, 0.88, 0.78), step(0.85, fHash(facadeCell + 7.0)));
    totalEmissiveRadiance += tone * vec3(0.78, 0.84, 0.88) * lit * 0.6 * (0.7 + 0.5 * fract(h2 * 13.0));
  } else {
    totalEmissiveRadiance += warm * lit * (0.15 + facadeRoom * 1.4) * (0.6 + 0.8 * fract(h2 * 13.0)) * (facadeShop > 0.5 ? 1.6 : 1.0);
  }
}
`;
