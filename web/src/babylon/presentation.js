// TAA reprojection already uses the WebGPU prepass. Only supersample
// coverage there, leaving the temporal history and lens single-sampled.
export function geometrySamples(settings, motionAA) {
  return (motionAA ? settings.coverage : settings.msaa) ? 4 : 1;
}

// Keep geometry, shadows, velocity and history at the budgeted resolution.
// Only reconstruct the final, tone-mapped colour at display density.
export function displaySize(w, h, cssWidth, cssHeight, dpr, maxSide) {
  if (!(w && h && cssWidth && cssHeight && dpr > 1)) return null;
  const scale = Math.min(
    dpr,
    Math.sqrt(4608000 / (cssWidth * cssHeight)),
    maxSide / Math.max(cssWidth, cssHeight)
  );
  const width = Math.round(cssWidth * scale),
    height = Math.round(cssHeight * scale);
  return width > w * 1.05 && height > h * 1.05 ? [width, height] : null;
}

// Cubic interpolation in each direction. Use four central texels as a
// hard envelope: a dark wire against the sky cannot gain a white outline.
export const displayShader = (unitSlope) => `
@group(0) @binding(0) var img: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;
struct Output {
  @builtin(position) point: vec4f,
  @location(0) uv: vec2f,
};
@vertex fn screen(@builtin(vertex_index) id: u32) -> Output {
  let p = vec2f(f32((id << 1u) & 2u), f32(id & 2u));
  return Output(vec4f(p*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),p);
}
@fragment fn present(input: Output) -> @location(0) vec4f {
  let size = vec2i(textureDimensions(img));
  let sourcePixel = input.uv*vec2f(size)-0.5;
  let p = vec2i(floor(sourcePixel));
  let f = fract(sourcePixel);
  let low = clamp(p,vec2i(0),size-1);
  let high = clamp(p+1,vec2i(0),size-1);
  let a = textureLoad(img,low,0).rgb;
  let b = textureLoad(img,vec2i(high.x,low.y),0).rgb;
  let c = textureLoad(img,vec2i(low.x,high.y),0).rgb;
  let d = textureLoad(img,high,0).rgb;
  let lo = min(min(a,b),min(c,d));
  let hi = max(max(a,b),max(c,d));
  let inv = 1.-f;
  ${
    unitSlope
      ? `
  // With cubic coefficient -1, the two inner weights normalize to
  // (1-f, f). In uniform areas the bounded result is already known.
  let rangeRGB = hi-lo;
  if (max(rangeRGB.r,max(rangeRGB.g,rangeRGB.b)) < 0.004) {
    return vec4f(mix(mix(a,b,f.x),mix(c,d,f.x),f.y),1.);
  }
  let footprint = f*inv;
  let l = -footprint*inv;
  let r = -footprint*f;
  let m = 1.+footprint;
  let t = f;`
      : `
  let l = -0.5*f*inv*inv;
  let r = -0.5*inv*f*f;
  let m = 1.-l-r;
  let t = f*(0.5+f*(2.-1.5*f))/m;`
  }
  let core = mix(mix(a,b,t.x),mix(c,d,t.x),t.y);
  let origin = vec2f(p)+0.5;
  let center = (origin+t)/vec2f(size);
  let start = (origin-1.)/vec2f(size);
  let end = (origin+2.)/vec2f(size);
  let left = textureSampleLevel(img,linearSampler,vec2f(start.x,center.y),0.).rgb;
  let right = textureSampleLevel(img,linearSampler,vec2f(end.x,center.y),0.).rgb;
  let above = textureSampleLevel(img,linearSampler,vec2f(center.x,start.y),0.).rgb;
  let below = textureSampleLevel(img,linearSampler,vec2f(center.x,end.y),0.).rgb;
  let x = l.x*left+r.x*right;
  let y = l.y*above+r.y*below;
  var color = (core*m.x*m.y+x*m.y+y*m.x)/(m.x+m.y-m.x*m.y);
  ${
    unitSlope
      ? `
  // Resolve a single step from the area covered by the two inner pixels.
  // Fade near diagonals where a small camera shift can flip the dominant axis.
  let weights = vec3f(0.2126,0.7152,0.0722);
  let gradX = abs(dot((b-a)+(d-c),weights));
  let gradY = abs(dot((c-a)+(d-b),weights));
  let horizontal = gradY>=gradX;
  let first = dot(select(mix(a,c,f.y),mix(a,b,f.x),horizontal),weights);
  let second = dot(select(mix(b,d,f.y),mix(c,d,f.x),horizontal),weights);
  let before = dot(select(left,above,horizontal),weights);
  let after = dot(select(right,below,horizontal),weights);
  let phase = select(f.x,f.y,horizontal);
  let extent = abs(before-after);
  // Travel exceeds the endpoint span for thin strokes and texture reversals.
  let travel = abs(before-first)+abs(first-second)+abs(second-after);
  let trust = smoothstep(0.08,0.24,extent)*smoothstep(0.02,0.10,abs(gradX-gradY))*
      smoothstep(0.10,0.50,abs(first-second)/max(0.001,extent))*
      (1.-smoothstep(0.02,0.11,travel-extent));
  let estimate = first+second-mix(after,before,phase);
  color += vec3f(clamp(estimate-dot(color,weights),-0.08,0.08)*trust*0.8);`
      : ''
  }
  return vec4f(clamp(color,lo,hi),1.);
}`;

export async function createDisplay(canvas, unitSlope = false) {
  const source = canvas.getContext('webgpu');
  const config = source?.getConfiguration?.();
  if (!config || !(config.usage & GPUTextureUsage.COPY_SRC)) return null;
  const { device, format } = config;
  const out = document.createElement('canvas');
  out.setAttribute('aria-hidden', 'true');
  out.style.cssText = 'position:fixed;inset:0;width:100vw;height:100dvh;pointer-events:none';
  const context = out.getContext('webgpu');
  if (!context) return null;
  const module = device.createShaderModule({ code: displayShader(unitSlope) });
  const pipeline = await device.createRenderPipelineAsync({
    layout: 'auto',
    vertex: { module, entryPoint: 'screen' },
    fragment: { module, entryPoint: 'present', targets: [{ format }] },
  });
  const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  let input,
    group,
    active = false;
  function close() {
    if (active) context.unconfigure();
    active = false;
    out.remove();
    input?.destroy();
    input = group = undefined;
  }
  function resize() {
    const { width, height } = canvas;
    const size = displaySize(
      width,
      height,
      canvas.clientWidth,
      canvas.clientHeight,
      window.devicePixelRatio,
      device.limits.maxTextureDimension2D
    );
    if (!size) {
      close();
      return;
    }
    if (
      active &&
      input.width === width &&
      input.height === height &&
      out.width === size[0] &&
      out.height === size[1]
    )
      return;
    close();
    [out.width, out.height] = size;
    context.configure({ device, format, alphaMode: 'opaque' });
    input = device.createTexture({
      size: [width, height],
      format,
      usage: GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING,
    });
    group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: input.createView() },
        { binding: 1, resource: sampler },
      ],
    });
    active = true;
  }
  function draw() {
    if (!active) return;
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToTexture({ texture: source.getCurrentTexture() }, { texture: input }, [
      input.width,
      input.height,
    ]);
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
    if (!out.isConnected) canvas.after(out);
  }
  return { draw, resize, close, stats: () => (active ? [out.width, out.height] : null) };
}
