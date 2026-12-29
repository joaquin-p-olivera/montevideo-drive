"""Render metre swatches using the shipped GLSL material hooks on unlit CC0 samples."""

import base64
import json
import subprocess
import sys
from io import BytesIO

from PIL import Image, ImageDraw, ImageFont

from .showcase import WEB, serve, sync_playwright

samples = [
    (
        "road",
        "Mezcla y sello",
        "peak/asphalt_02_diff_4k.jpg",
        3,
        1.98,
        1.65,
        "3 m  •  Asphalt 02  /  N GL + ORM-A",
    ),
    (
        "mark",
        "Demarcación",
        "fractures.png",
        12,
        0,
        1,
        "12 m  •  Desgaste procedural  /  RGB",
    ),
    (
        "sidewalk",
        "Baldosa",
        "concrete_tiles_diff_1k.jpg",
        1.85,
        6.7,
        1.25,
        "1,85 m  •  Concrete Tiles  /  ORM",
    ),
    (
        "curb",
        "Cordón",
        "concrete_pavement_diff_1k.jpg",
        1.8,
        5.25,
        2.0,
        "1,8 m  •  Concrete Pavement  /  G rugosidad",
    ),
]
program = """import {DryGround} from './src/rivera-lab/dry-ground.js';
import {ShaderLanguage,NullEngine,PBRMaterial,Scene} from '@babylonjs/core';
const engine=new NullEngine(),scene=new Scene(engine);
console.log(JSON.stringify(['road','mark','sidewalk','curb'].map(name=>{
const p=new DryGround(new PBRMaterial(name,scene));
return p.getCustomCode('fragment',ShaderLanguage.GLSL).CUSTOM_FRAGMENT_BEFORE_LIGHTS})))"""


def render(path):
    code = json.loads(
        subprocess.check_output(
            ["node", "--input-type=module", "-e", program], cwd=WEB
        ).splitlines()[-1]
    )
    sheet = Image.new("RGB", (1110, 790), "#171e24")
    draw = ImageDraw.Draw(sheet)

    def label(x, y, s, n=20, color="white"):
        draw.text((x, y), s, font=ImageFont.truetype("DejaVuSans.ttf", n), fill=color)

    label(40, 22, "RIVERA    /    SUELO SECO      •      MUESTRAS DE ACABADO", 24)
    label(40, 63, "1 m", 17)
    for i in range(10):
        draw.rectangle(
            (88 + 25 * i, 67, 112 + 25 * i, 79), fill=["white", "#dbac58"][i % 2]
        )
    label(360, 61, "2 m por paño   /   250 px por metro   /   sin iluminación", 18)
    with serve(WEB / "public") as host, sync_playwright() as pw:
        b = pw.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=["--enable-unsafe-swiftshader", "--use-angle=swiftshader"],
        )
        p = b.new_page()
        p.goto(host + "textures/fractures.png")
        for i, ((kind, title, src, scale, d, gain, caption), chunk) in enumerate(
            zip(samples, code)
        ):
            data = p.evaluate(
                """async ([name,file,period,across,gain,chunk])=>{
      const canvas=document.createElement('canvas');canvas.width=500;canvas.height=200;
      const g=canvas.getContext('webgl2'), program=g.createProgram();
      function add(type,source){
        let shader=g.createShader(type);g.shaderSource(shader,'#version 300 es\\n'+source);g.compileShader(shader);
        if (!g.getShaderParameter(shader,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(shader));
        g.attachShader(program,shader);
      }
      add(g.VERTEX_SHADER,'void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}');
      add(g.FRAGMENT_SHADER,`precision highp float;
        out vec4 result;
        uniform sampler2D scan;
        void main(){
          float dryFinish=1.;
          vec2 m=gl_FragCoord.xy/250.-vec2(1.,.4);
          vec2 axis=vec2(cos(.559),sin(.559));
          vec2 xy=vec2(-111.71,192.99)+axis*(m.x-13.)+vec2(axis.y,-axis.x)*(m.y+float(${across}));
          vec3 vPositionW=vec3(xy.x+116.,0.,188.-xy.y);
          vec3 rgb=texture(scan,xy/float(${period})).rgb;
          vec3 surfaceAlbedo=pow(rgb,vec3(2.2))/float(${gain});
          ${name==='mark'?'surfaceAlbedo=vec3(1.,.69,.12)*(.86-.38*rgb.r);':''}
          ${chunk}
          ${name==='mark'?'if(abs(abs(m.y)-.1)>.052)surfaceAlbedo=vec3(.12);':''}
          result=vec4(pow(surfaceAlbedo,vec3(1./2.2)),1.);
        }`);
      g.linkProgram(program);g.useProgram(program);
      const img=new Image();img.src='/textures/'+file;await img.decode();
      g.bindTexture(g.TEXTURE_2D,g.createTexture());g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,img);g.generateMipmap(g.TEXTURE_2D);
      g.drawArrays(g.TRIANGLES,0,3);return canvas.toDataURL();
      }""",
                [kind, src, scale, d, gain, chunk],
            )
            x = 40 + i % 2 * 530
            y = 105 + i // 2 * 290
            label(x, y, title, 20, "#eac57e")
            sheet.paste(
                Image.open(BytesIO(base64.b64decode(data.split(",")[1]))), (x, y + 35)
            )
            label(x, y + 245, caption, 17)
        b.close()
    label(
        40, 700, "Escaneos CC0 de Poly Haven   /   Máscaras MIT de Montevideo Drive", 18
    )
    label(
        40,
        734,
        "Albedo sRGB · datos lineales · ganancia de referencia por material · ver capturas de Play para el resultado final",
        16,
    )
    sheet.save(path, quality=94)


if __name__ == "__main__":
    render(sys.argv[1])
