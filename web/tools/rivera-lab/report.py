"""Build the public matched-pose gallery and a self-contained local viewer."""
import argparse
import base64
import csv
import io
import json
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

TITLES = {
    "display": ("TaTa · vidrieras", "Paños con contenido detrás del vidrio, marcos y zócalo. Mirá cómo se conservan los reflejos de la calle."),
    "rivera": ("Rivera · cámara de referencia", "Posición y rumbo de Mapillary 1632134304603562. La cámara de la foto tiene una óptica diferente."),
    "corner": ("Esquina · Solano López", "La marquesina gira hacia Solano. El local y la calzada conservan sus dimensiones."),
    "canopy": ("Copas frente a More", "Las ramas secundarias ocupan parte de los huecos entre grupos de hojas. Se conserva la altura de paso."),
    "avenue": ("Avenida · luz diurna", "Mirando hacia el este por Rivera. Observá el color en la sombra de los edificios y bajo las copas."),
    "wet": ("Pavimento mojado", "El reflejo usa objetos visibles en pantalla. Cuando faltan datos se mantiene el reflejo base."),
    "night": ("Vidrieras de noche", "Luz de los comercios y asfalto mojado. El brillo de los estantes es una aproximación."),
}
ISOLATED = [
    ("glass","display","Vidrieras","Distribución de estantes reconstruida a partir de la rectificación."),
    ("pbr","display","Materiales PBR","Revoque con relieve, hormigón, marcos y juntas bajo la marquesina."),
    ("trees","canopy","Arbolado","Segunda ramificación de las copas con el atlas existente."),
    ("gi","avenue","Iluminación indirecta","Rebote de largo alcance y transferencia precalculada desde la altura de techos."),
    ("ssr","wet","Reflejos SSR","Trazado adicional sobre pavimento mojado. Sólo cambian las superficies con un cruce válido."),
    ("ssr","night","SSR nocturno","Control con menos pavimento visible y menor luz disponible."),
]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('captures',type=Path)
    parser.add_argument('docs',type=Path)
    parser.add_argument('viewer',type=Path)
    args = parser.parse_args()
    args.docs.mkdir(exist_ok=True,parents=True)
    modes = [('all',name,*description) for name,description in TITLES.items()] + ISOLATED
    images, rows, metrics = {}, [], []
    for mode,name,title,caption in modes:
        renders, names, counts = [], [], []
        for tag in ['base',mode]:
            root = args.captures/tag
            if (root/".private").exists():
                raise ValueError(f"Private captures excluded from public reports: {root}")
            counts.append(json.loads((root/'metrics.json').read_text())[name])
            im = Image.open(root/(name+'.png')).convert('RGB')
            renders.append(im)
            key = tag+'-'+name
            names.append(key)
            if key not in images:
                data = io.BytesIO()
                im.save(data,'JPEG',quality=92,subsampling=0,optimize=True)
                images[key]='data:image/jpeg;base64,'+base64.b64encode(data.getvalue()).decode()
                (args.docs/(key+'.jpg')).write_bytes(data.getvalue())
        a,b = counts
        assert all(a[k]==b[k] for k in ('camera','hour','weather'))
        delta = ImageStat.Stat(ImageChops.difference(*renders)).mean
        metrics.append(dict(mode=mode, pose=name, base=a, experiment=b, meanAbsRGB=round(sum(delta)/3,3)))
        def counter(key,label):
            return f"{label}   {a[key]:,} → {b[key]:,}".replace(',','.')
        condition = ('Conjunto' if mode=='all' else 'Aislado') + f" · {a['hour']} h · "
        condition += 'Tras la lluvia' if a['weather']=='wet' else 'Despejado'
        rows.append(dict(title=title if mode=='all' else 'Sólo '+title,caption=caption,
                         condition=condition,a=names[0],b=names[1], calls=counter('calls','Llamadas'),
                         tris=counter('triangles','Triángulos')))
    with (args.captures/'tower.csv').open() as stream:
        points = [[float(v) for v in row] for row in list(csv.reader(stream))[1:]]
    template = Path(__file__).with_name('viewer.html').read_text()
    for name,content in [('DATA',rows),('IMAGES',images),('POINTS',points)]:
        template = template.replace('/*__'+name+'__*/[]',json.dumps(content,ensure_ascii=False))
    args.viewer.write_text(template)
    (args.docs/'metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')
    (args.docs/'tower.csv').write_bytes((args.captures/'tower.csv').read_bytes())
    (args.docs/'stereo.json').write_bytes((args.captures/'stereo.json').read_bytes())


if __name__=='__main__':
    main()
