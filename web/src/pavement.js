import { solanoFinish } from './solano-walk.js';
import { roadUniforms } from './rain.js';
import { ShaderChunk } from 'three';

// Asphalt 02 contains a long fissure around u=.12. Blend in an intact
// strip of the same scan before applying the larger street fracture mask.
// Use matching coordinates for albedo, roughness and the tangent normal.
function patchAsphalt(source) {
  for (const chunk of ['map_fragment', 'roughnessmap_fragment', 'normal_fragment_maps']) {
    source = source.replace(
      '#include <' + chunk + '>',
      ShaderChunk[chunk].replaceAll('texture2D(', 'asphaltSample(')
    );
  }
  return (
    /* glsl */ `
    vec4 asphaltSample(sampler2D layer, vec2 uv) {
      float repair = 1.-smoothstep(.048,.092,abs(fract(uv.x)-.122));
      return mix(texture2D(layer,uv),texture2D(layer,uv+vec2(.34,.17)),repair);
    }
  ` + source
  );
}

// Vary aggregate exposure at a larger scale than the repeating Poly Haven
// textures. Anchor to map metres so the pattern continues across UV seams.
export function pavementFinish(material, kind, contact, fractures, size, polish = null) {
  material.userData.pavement = true;
  const curb = kind === 'curb';
  const sidewalk = kind === 'sidewalk';
  const paint = kind === 'paint';
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|pavement:' + kind;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, roadUniforms);
    // Pavement never samples the road track map. Reuse its sampler.
    shader.uniforms.uPolish = { value: sidewalk ? contact.userData.roots : polish };
    if (sidewalk || curb) shader.uniforms.uDrive = { value: contact.userData.drives };
    shader.uniforms.uContact = { value: contact };
    shader.uniforms.uStreetSize = { value: size };
    shader.uniforms.uFractures = { value: fractures };
    shader.vertexShader =
      'varying vec3 vPavement;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vPavement = position;'
      );
    if (curb) {
      shader.vertexShader =
        'attribute float curbLevel, curbMeters; varying float vCurbLevel,vCurbU;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\n vCurbLevel = curbLevel; vCurbU = curbMeters;'
        );
      shader.fragmentShader = 'varying float vCurbLevel,vCurbU;\n' + shader.fragmentShader;
    }
    shader.fragmentShader =
      /* glsl */ `
      varying vec3 vPavement;
      uniform sampler2D uDrive;
      uniform sampler2D uContact, uFractures, uPolish;
      uniform vec2 uStreetSize;
      uniform float uWaterFinish, uWear, uWet, uMirrorWeight;
      uniform sampler2D uAggregate, uDrainage, uRoadMirror;
      uniform mat4 uRoadProjection;
      uniform vec4 uRoadPlane;
      float aggregateHash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031,.11369,.13787));
        q += dot(q,q.yzx + 19.19);
        return fract((q.x + q.y)*q.z);
      }
      float aggregate(vec2 p) {
        vec2 i = floor(p), f = smoothstep(vec2(0.),vec2(1.),fract(p));
        return mix(mix(aggregateHash(i),aggregateHash(i+vec2(1.,0.)),f.x),
                   mix(aggregateHash(i+vec2(0.,1.)),aggregateHash(i+1.),f.x),f.y);
      }
    ` +
      shader.fragmentShader
        .replace(
          '#include <roughnessmap_fragment>',
          /* glsl */ `
      #include <roughnessmap_fragment>
      vec2 eastNorth = vec2(vPavement.x,-vPavement.z);
      vec2 surface = eastNorth ${curb ? '+ vPavement.y * vec2(.7, .9)' : ''};
      float contact = texture2D(uContact,eastNorth/uStreetSize+.5).r;
      float pavingPatch = aggregate(surface*.21) - .5;
      float grit = aggregate(surface*7.) - .5;
      float footprint = length(fwidth(surface));
      float closeUp = 1. - smoothstep(.035,.13,footprint);
      float grain = (aggregate(surface*51.)-.5)*(1.-smoothstep(.008,.047,footprint));
      float wear = pavingPatch*.48 + grit*.31*closeUp + grain*.47;
      // Dust in depressions and along the toe of the curb. Use the same
      // field on both sides of the seam without displacing geometry.
      float dust = smoothstep(.015,.48,contact)*(.73+.55*grit+.33*pavingPatch);
      diffuseColor.rgb *= mix(vec3(1.),vec3(.87,.75,.61),dust);
      vec3 roadEye=normalize(cameraPosition-vPavement);
      vec2 runoffUV=surface/23.+pavingPatch*.014;
      float pool=texture2D(uDrainage,runoffUV).r;
      float film=uWet*smoothstep(.49,.81,1.-pool+.19*pavingPatch-.14*grit);
      float relief = .003*grit+.0012*grain;
      diffuseColor.rgb *= (1.+wear)*(1.-contact*${curb ? '.34' : '.86'});
      roughnessFactor = clamp(roughnessFactor-wear*.53,.48,1.);
      ${
        sidewalk
          ? `
        // Six square tiles per 1.85 m. Respect the separately surveyed
        // Rambla bands and keep the original Solano grout from world.js.
        vec2 cell = paving*6.;
        vec2 px = max(fwidth(cell),vec2(.001));
        vec2 edge = abs(fract(cell+.5)-.5);
        vec2 joint = (1.-smoothstep(vec2(0.),px*.7+.027,edge))*min(vec2(1.),.075/px);
        float groove = max(joint.x,joint.y);
        float tile = aggregateHash(floor(cell))-.5;
        float nearby = 1.-smoothstep(.1,.43,max(px.x,px.y));
        vec2 ribs = abs(fract(cell*3.+.5)-.5);
        float scoring = 1.-smoothstep(.01,.05+max(px.x,px.y),min(ribs.x,ribs.y));
        if (vRambla < .5) {
          diffuseColor.rgb *= (1.+.29*tile*nearby)*(1.-(strip ? .18 : .52)*groove-.21*scoring*nearby);
          roughnessFactor = clamp(roughnessFactor+.13*tile*nearby,.55,1.);
          float chipped=smoothstep(.08,.48,grit+.46*grain+.35*tile);
          diffuseColor.rgb *= 1.-.28*groove*chipped;
          relief -= .003*chipped*groove;
          relief -= .004*groove+.0015*scoring*nearby;
          // Local loss of grout and a bevel where adjacent tiles meet.
          vec2 bevel=1.-smoothstep(vec2(.018),.079+px*.5,edge);
          float worn=max(bevel.x,bevel.y)*nearby;
          // Loss of a corner exposes a darker bedding layer along both
          // joints. Use the existing tile seed for a stationary pattern.
          float corner=1.-smoothstep(.03,.14+max(px.x,px.y),edge.x+edge.y);
          float bedding=corner*nearby*smoothstep(.07,.36,tile+.37*grit);
          float dampJoint=groove*nearby*smoothstep(-.16,.28,-pavingPatch+.31*grit);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.092,.077,.059),.63*bedding);
          diffuseColor.rgb*=mix(vec3(1.),vec3(.68,.73,.55),dampJoint);
          relief-=.0028*worn+.007*bedding;
          // Replaced groups of tiles keep the original joints. A faint
          // edge on the older side reveals the bedding, even in shade.
          float lot=aggregateHash(floor(cell/vec2(4.,3.)));
          float relaid=smoothstep(.73,.84,lot)*nearby*uWear;
          float scaleLoss=nearby*smoothstep(.13,.42,grit+.37*tile)*uWear;
          diffuseColor.rgb*=mix(vec3(1.),vec3(1.15,1.18,1.21),relaid);
          diffuseColor.rgb*=1.-scaleLoss*(.16+.34*worn);
          roughnessFactor=clamp(roughnessFactor+.065*scaleLoss-.12*relaid,.46,1.);
          relief-=.0031*scaleLoss*worn;
          film=max(film,.48*uWet*dampJoint);
          diffuseColor.rgb*=1.+.13*worn-.26*groove*chipped;
        }
        vec2 rootGrid=vec2(textureSize(uPolish,0));
        vec2 rootUV=eastNorth/uStreetSize+.5;
        vec4 root=texture2D(uPolish,rootUV);
        if(root.a>.5) {
          vec2 delta=(fract(rootUV*rootGrid)-.5-(root.rg*255.-128.)/80.)*uStreetSize/rootGrid;
          float radial=length(delta)+.082*grit+.034*grain;
          float band=root.b;
          float soil=1.-smoothstep(band-.10,band+.08,radial);
          float edgeDust=1.-smoothstep(band,band+.32,radial);
          vec3 earth=vec3(.084,.053,.029)*(.94+.81*grit+.6*grain)*(1.-.45*uWet);
          diffuseColor.rgb=mix(diffuseColor.rgb*(1.-.29*edgeDust),earth,soil);
          roughnessFactor=mix(roughnessFactor,.94-.28*uWet,soil);
          relief-=.018*soil;
        }
      `
          : curb
            ? `
        float pits = smoothstep(.14,.43,grain+.3*grit);
        diffuseColor.rgb *= (1.-.46*pits)*vec3(.96,.94,.92);
        float lip = smoothstep(.87,.99,vCurbLevel);
        float dirt = 1.-smoothstep(.02,.66,vCurbLevel+.24*grit);
        float spall=lip*smoothstep(.09,.45,grain+.32*grit)*closeUp;
        diffuseColor.rgb *= 1.+.36*lip-.49*dirt-.47*spall;
        relief-=.004*spall;
        roughnessFactor=mix(roughnessFactor,.93,spall);
        float station=vCurbU/1.18;
        float pixel=max(fwidth(station),.0001);
        float edge=abs(fract(station+.5)-.5);
        float join=(1.-smoothstep(.002,.013+.55*pixel,edge))*min(1.,.019/pixel);
        float slab=aggregateHash(vec2(floor(station),.27))-.5;
        float notch=join*smoothstep(.41,.88,vCurbLevel+.42*grit);
        diffuseColor.rgb*=1.+.19*slab*closeUp-.38*join-.26*notch;
        // Short worn red returns on Arrascaeta approaching Verdi.
        // Coordinates in metres from the junction, towards Rivera.
        vec2 corner=eastNorth-vec2(110.99,224.29);
        float back=dot(corner,vec2(-.866,.5));
        float across=dot(corner,vec2(.5,.866));
        if(back>5. && back<25. && abs(across)<6.6){
          float stripe=smoothstep(5.,7.,back)*(1.-smoothstep(22.,24.,back));
          stripe*=smoothstep(2.,3.,abs(across))*(1.-smoothstep(6.,6.6,abs(across)));
          stripe*=smoothstep(.02,.36,vCurbLevel)*(1.-smoothstep(.08,.38,wear+spall));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.34,.036,.024)*(1.+wear-.65*join-.34*dirt),stripe*.87);
        }
        relief -= .002*pits+.006*lip+.004*join+.005*notch;
      `
            : `
        // One world-space fracture field passes through both road
        // materials and the paint. Vary its intensity across the block.
        // A small offset along the eye ray adds parallax to the loose
        // aggregate without changing intersections or painted line positions.
        vec2 gritUV=surface/5.;
        float stone=texture2D(uAggregate,gritUV).r-.5;
        gritUV+=stone*.00085*roadEye.xz/max(.22,roadEye.y);
        stone=(texture2D(uAggregate,gritUV).r-.5)*closeUp;
        relief+=stone*.0028;
        diffuseColor.rgb*=1.+stone*.52;
        roughnessFactor+=stone*.21;
        float crack = texture2D(uFractures,surface/16.).r;
        // Spalled aggregate follows the existing fracture, tapering out
        // before the thin edge becomes subpixel.
        float shoulder=texture2D(uFractures,(surface+vec2(.027,-.024))/16.).r;
        float ravel=shoulder*(1.-crack)*closeUp;
        diffuseColor.rgb*=1.+ravel*(.16+.46*stone);
        relief-=.003*ravel;
        crack *= .66+.34*smoothstep(-.32,.21,pavingPatch);
        float stain = smoothstep(.03,.39,aggregate(surface*.73)-.5+.24*grit);
        // Use the same aggregate field on the two sides of a repair.
        // Changes in the binder affect both gloss and the fracture line.
        float margin=pavingPatch+(.052*grit+.027*stone)*closeUp;
        float binder=smoothstep(.149,.183,margin);
        float seal=smoothstep(.117,.146,margin)*(1.-smoothstep(.146,.169,margin));
        relief+=.002*binder-.0035*seal;
        diffuseColor.rgb*=1.-.21*binder-.12*seal*closeUp;
        roughnessFactor+=.07*binder-.12*seal;
        crack*=1.-.75*binder;
        diffuseColor.rgb *= (1.-.76*crack)*(1.-.24*stain);
        ${
          !paint
            ? `
          // Runoff follows the measured curb contact. Break up the
          // sediment with the same aggregate as the adjacent asphalt.
          float gutter=smoothstep(.035,.29,contact)*clamp(.74+.58*grit+.39*stone,0.,1.);
          film=max(film,uWet*gutter*(.75+.2*pavingPatch));
          diffuseColor.rgb*=mix(vec3(1.),vec3(.94,.84,.73),gutter);
          // Sediment on the shoulder, a darker scoured channel against
          // the curb. Keep it in the material so wheel heights stay intact.
          float channel=gutter*smoothstep(.12,.38,contact+.07*grit);
          float silt=gutter*(1.-channel)*smoothstep(-.1,.31,stone+grit);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.082,.063,.042),silt*.48);
          relief-=.002*gutter+.005*channel-.002*silt;
          roughnessFactor-=channel*(.04+.12*uWet);
          float gutterToe=channel*smoothstep(.30,.55,contact+.055*grit);
          diffuseColor.rgb*=1.-channel*(.15+.16*uWet)-.19*gutterToe;
          roughnessFactor-=.055*gutterToe;
          relief-=.0025*gutterToe;

          // Approximate saw-cut repair visible in Mapillary 1811779449156316.
          // Its outline follows the local road bearing, not the camera GPS.
          vec2 corner=eastNorth-vec2(110.99,224.29);
          if(dot(corner,corner)<900.){
            vec2 patchUV=vec2(dot(corner,vec2(-.866,.5)),dot(corner,vec2(.5,.866)));
            vec2 offset=abs(patchUV-vec2(18.,1.25))-vec2(2.48,1.42);
            float cut=max(offset.x,offset.y)+.108*grit+.04*stone;
            float fill=1.-smoothstep(-.055,.055,cut);
            float rim=1.-smoothstep(.025,.09,abs(cut));
            diffuseColor.rgb*=1.-fill*(.32-.18*grit)-.24*rim;
            roughnessFactor+=.09*fill;
            relief+=.003*fill-.006*rim;
            crack*=1.-fill;
          }
          float track=texture2D(uPolish,eastNorth/uStreetSize+.5).r;
          track*=clamp(.72+pavingPatch+.32*grit,.12,1.);
          diffuseColor.rgb *= (1.-.20*track)*mix(vec3(1.),vec3(1.08,.96,.84),stain*.45);
          roughnessFactor-=.18*track;
          relief-=.0018*track;
          // Older binder oxidises between tyre paths. Use the actual
          // carriageway and travel directions, never a screen-space stripe.
          float aged=uWear*smoothstep(-.26,.28,-margin+.12*stone);
          float polish=uWear*smoothstep(.08,.79,track)*(1.-.66*binder);
          float tar=uWear*clamp(seal*(.78+.46*grit)+.48*ravel,0.,1.);
          diffuseColor.rgb*=mix(vec3(1.),vec3(1.12,1.02,.93),uWear);
          diffuseColor.rgb*=1.+.17*aged-.29*polish-.32*tar;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.105,.094,.084),.13*aged*(1.-track));
          roughnessFactor+=.065*aged-.13*polish-.17*tar;
          relief+=.0016*tar-.0011*polish;
          // Washed-out gravel where gutter deposits meet a worn tyre
          // track. Keep the physical road plane unchanged.
          float gritLine=uWear*gutter*(1.-channel)*smoothstep(.09,.39,stone+.28*grain);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.27,.215,.157),.43*gritLine);
          relief+=.0016*gritLine;
        `
            : ''
        }
        relief -= .006*crack;
        roughnessFactor = clamp(roughnessFactor+.15*crack-.13*stain,.46,1.);
        ${
          kind === 'road_concrete'
            ? `
          // Modulate both the roughness and the normal from aggregate
          // in the concrete scan, in addition to the fine normal map.
          float chips = clamp((sampledDiffuseColor.g-.17)*3.,-.4,.5);
          roughnessFactor = clamp(roughnessFactor-.24*chips,.51,1.);
          relief += .0024*chips;
        `
            : ''
        }
        ${
          paint
            ? `
          float flake = smoothstep(.12,.41,grain+grit*.56+pavingPatch*.31);
          diffuseColor.rgb *= .87-.65*flake;
          float thinPaint=uWear*smoothstep(.019,.31,grit+.43*pavingPatch);
          diffuseColor.rgb*=1.-.29*thinPaint;
          roughnessFactor+=.054*thinPaint;

        `
            : ''
        }
      `
      }
      ${
        sidewalk || curb
          ? `
        vec2 entryUV=eastNorth/uStreetSize+.5;
        vec4 entry=floor(texture2D(uDrive,entryUV)*255.+.5);
        ${
          sidewalk
            ? `
        if(entry.w==1. && vRambla<.5 && !strip) {
          vec2 grid=vec2(textureSize(uDrive,0));
          vec2 d=(fract(entryUV*grid)-.5)*uStreetSize/grid;
          float fromLip=abs((entry.z-128.)/72.+dot(d,(entry.xy-128.)/127.));
          // Require contact with the measured step so the infinite
          // tangent does not extend the band into a crossing.
          float margin=smoothstep(.066,.25,contact)*closeUp;
          float joint=fromLip-.16+.019*grit;
          float cap=margin*(1.-smoothstep(-.018,.018,joint));
          float cut=margin*(1.-smoothstep(.003,.022,abs(joint)));
          float bevel=1.-smoothstep(.004,.038,fromLip);
          vec3 cement=vec3(.191,.179,.157)*(1.+wear+.20*grain+.48*bevel-.31*contact);
          diffuseColor.rgb=mix(diffuseColor.rgb,cement,cap)*(1.-.51*cut);
          relief=mix(relief,.002*grit-.006*bevel,cap)-.005*cut;
          roughnessFactor=mix(roughnessFactor,.84+.08*grit,cap);
        }
        `
            : ''
        }
        if(entry.w>1.) {
          vec2 grid=vec2(textureSize(uDrive,0));
          vec2 d=(fract(entryUV*grid)-.5)*uStreetSize/grid;
          float angle=(entry.z/128.-1.)*3.14159265;
          vec2 axis=vec2(cos(angle),sin(angle));
          vec2 q=abs((entry.xy-128.)/vec2(32.,20.)+vec2(dot(d,axis),dot(d,vec2(axis.y,-axis.x))));
          vec2 halfSpan=vec2(floor(entry.w/16.),mod(entry.w,16.))*.25;
          float side=q.x-halfSpan.x;
          float along=q.y-halfSpan.y;
          float apron=(1.-smoothstep(-.05,.08,side))*(1.-smoothstep(.12,.28,along));
          float wheel=1.-smoothstep(.07,.26,abs(q.x-.76+.035*grit));
          float cut=(1.-smoothstep(.01,.054,abs(side+.022*grit)))*(1.-smoothstep(.08,.24,along))*closeUp;
          diffuseColor.rgb*=1.-.26*cut-apron*(.055+wheel*(.17+.09*uWet)-.13*grit);
          roughnessFactor-=.085*apron*wheel;
          // At measured vehicle accesses the ramp meets the tiled walk
          // across a transverse joint. Scuffing follows both wheel paths.
          float seam=apron*closeUp*(1.-smoothstep(.007,.044,abs(along+.04+.018*grit)));
          float rubber=apron*wheel*smoothstep(.06,.37,grain+.67*grit);
          diffuseColor.rgb*=1.-.39*seam-.18*rubber;
          roughnessFactor-=.07*rubber;
          relief-=.006*cut+.003*apron*wheel+.005*seam;
        }
      `
          : ''
      }
      ${solanoFinish(kind)}
      diffuseColor.rgb*=mix(vec3(1.),vec3(.53,.56,.59),uWet*${paint ? '.35' : '1.'})*(1.-film*.22);
      roughnessFactor=mix(roughnessFactor,max(.09,.49-.38*film+.09*grit),uWet);
      relief*=1.-.78*film;
      // The damp fringe still exposes the aggregate. Only pooled water
      // covers the micro-normal and supports a sharp coherent reflection.
      float continuousFilm=smoothstep(.23,.92,film);
      float meniscus=uWaterFinish*uWet*film*(1.-continuousFilm);
      roughnessFactor=mix(roughnessFactor,clamp(.57-.39*continuousFilm+.046*grit,.17,.66),uWaterFinish*uWet);
      diffuseColor.rgb*=1.-.23*meniscus;
    `
        )
        .replace(
          '#include <normal_fragment_maps>',
          /* glsl */ `
      #include <normal_fragment_maps>
      // Millimetre-scale relief, filtered out as the road recedes.
      vec3 du = dFdx(-vViewPosition), dv = dFdy(-vViewPosition);
      vec3 a = cross(dv, normal), b = cross(normal, du);
      float area = dot(du, a);
      vec3 grad = dFdx(relief)*a + dFdy(relief)*b;
      normal = normalize(normal - closeUp * sign(area) * grad / max(abs(area),1.e-8));
      ${paint ? 'if (flake>.82 || crack>.43) discard;' : ''}
    `
        );
    if (!curb && !sidewalk)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        /* glsl */ `
      if (uMirrorWeight>0.) {
        float gap=dot(uRoadPlane,vec4(vPavement,1.));
        vec4 coord=uRoadProjection*vec4(vPavement-gap*uRoadPlane.xyz,1.);
        vec2 uv=coord.xy/max(.001,coord.w);
        uv+=vec2(grit,grain+.36*grit)*(.012-.009*film);
        vec2 edge=smoothstep(vec2(0.),vec2(.05),min(uv,1.-uv));
        float fresnel=.075+.79*pow(1.-clamp(dot(roadEye,uRoadPlane.xyz),0.,1.),4.);
        float weight=fresnel*edge.x*edge.y*uMirrorWeight*(.09+.63*film);
        weight*=1.-smoothstep(.22,.96,abs(gap));
        vec2 spread=vec2(.001,.006)*(1.-.88*film);
        vec3 reflected=texture2D(uRoadMirror,uv).rgb*.5+
          .25*(texture2D(uRoadMirror,uv+spread).rgb+texture2D(uRoadMirror,uv-spread).rgb);
        // Fit reflected sky saturation to a dirty, shallow road film.
        // Preserve vehicles, warm signs and white solar highlights.
        float skyExcess=max(0.,reflected.b-max(reflected.r,reflected.g));
        float blueSky=smoothstep(.045,.38,skyExcess/(.14+reflected.b));
        float haze=uWaterFinish*blueSky;
        float grey=dot(reflected,vec3(.2126,.7152,.0722));
        reflected=mix(reflected,grey*vec3(.95,.98,1.04),.64*haze);
        weight*=mix(1.,(.48+.47*continuousFilm)*(1.-.27*blueSky),uWaterFinish);
        // Limit HDR sky streaks so lane paint remains legible.
        reflected/=1.+.28*max(reflected.r,max(reflected.g,reflected.b));
        // Reflections of the sky also arrive via the environment BRDF.
        // Temper only its blue excess, even outside the mirror crop.
        outgoingLight=mix(outgoingLight,reflected,weight*${paint ? '.33' : '1.'});
      }
      float wetBlue=max(0.,outgoingLight.b-max(outgoingLight.r,outgoingLight.g));
      outgoingLight+=vec3(.27,.12,-.53)*wetBlue*uWaterFinish*uWet;
      #include <opaque_fragment>
    `
      );
    if (kind === 'road') shader.fragmentShader = patchAsphalt(shader.fragmentShader);
  };
}
