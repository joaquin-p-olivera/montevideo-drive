async () => {
  const T = await import('three')
  const { GLTFLoader } = await import('/three/examples/jsm/loaders/GLTFLoader.js')
  const loader = new GLTFLoader()
  const manifest = await (await fetch('/facades.json')).json()
  const stats = { modules: 0, frames: 0, thresholds: 0, sharedEdges: 0 }
  const renderer = new T.WebGLRenderer()
  renderer.setSize(400, 240)
  const camera = new T.PerspectiveCamera(60, 400/240, .1, 1000)
  const endpoints = new Map()
  // Compare vertices from the indexed primitives actually loaded by Three.js.
  const key = v => v.map(n => Math.round(n*1000)).join('/')
  for (const tile of manifest.tiles) {
    if (!tile.walls.length) continue
    const scene = new T.Scene(), lod = new T.LOD()
    scene.add(lod, new T.HemisphereLight(0xffffff, 0x444444, 2))
    const center = new T.Vector3(...tile.walls[0].baseLocal)
    lod.position.copy(center)
    for (const name of ['near','far']) {
      const model = (await loader.loadAsync('/'+tile.lods[name].path)).scene
      const meshes = []
      model.traverse(o => { if (o.isMesh) meshes.push(o) })
      if (meshes.length !== tile.lods[name].primitives) throw Error('Missing primitives')
      for (const wall of tile.walls) {
        const points = new Set()
        for (const {primitive, firstTriangle, count} of wall.ranges[name]) {
          const { index, attributes } = meshes[primitive].geometry
          for (let j = 3*firstTriangle; j < 3*(firstTriangle+count); j++) {
            const v = new T.Vector3().fromBufferAttribute(attributes.position, index.getX(j))
            points.add(key(v.toArray()))
          }
        }
        const base = new T.Vector3(...wall.baseLocal)
        const u = new T.Vector3(...wall.right), normal = u.clone().cross(new T.Vector3(0,1,0))
        function checkPoint(value) {
          // Test nearest float32 at neighbouring millimetre quantization boundaries.
          if (points.has(key(value)) || points.has(key(value.map(Math.fround)))) return
          throw Error('Missing corner on '+wall.wallId+' '+name+' '+value)
        }
        for (const p of wall.architecture.cutLocal) checkPoint(p)
        for (const opening of wall.openings) {
          if (!opening.nearRectM) continue
          let [x,y,w,h] = name === 'near' ? opening.nearRectM : opening.rectM
          if (wall.reverseAlong) x = wall.sizeM[0]-x-w
          for (const dx of [0,w]) for (const dy of [0,h]) {
            const v = base.clone().addScaledVector(u, x+dx).addScaledVector(normal, name==='near' ? -.13 : 0)
            v.y += y+dy
            checkPoint(v.toArray())
          }
          if (name === 'near') stats.thresholds++
        }
        if (name === 'near') {
          stats.modules++
          for (let i=0; i<2; i++) {
            const id = wall.buildingId+'-'+wall.endpoints[wall.reverseAlong ? 1-i : i].join('/')
            const p = wall.architecture.cutLocal
            const edge = [p[i], p[3-i]]
            if (endpoints.has(id)) {
              const prev = endpoints.get(id)
              if (edge.some((v,j) => new T.Vector3(...v).distanceTo(new T.Vector3(...prev[j])) > .002))
                throw Error('Detached adjacent module '+id)
              stats.sharedEdges++
            }
            endpoints.set(id,edge)
          }
        }
      }
      model.position.sub(center)
      lod.addLevel(model, name === 'near' ? 0 : 40)
    }
    for (const distance of [9,60,9]) {
      camera.position.copy(center).add(new T.Vector3(0,4,distance))
      camera.lookAt(center.clone().add(new T.Vector3(0,4,0)))
      camera.updateMatrixWorld()
      scene.updateMatrixWorld()
      lod.update(camera)
      const visible = lod.levels.map(level => level.object.visible)
      if (visible[0] !== (distance<40) || visible[0] === visible[1]) throw Error('LOD visibility')
      scene.traverse(o => { if (o.isMesh) o.frustumCulled = false })
      renderer.render(scene, camera)
      const expected = tile.lods[distance<40 ? 'near' : 'far'].triangles
      if (renderer.info.render.triangles !== expected) throw Error('Wrong triangle count')
      stats.frames++
    }
    scene.traverse(o => {
      if (!o.isMesh) return
      o.geometry.dispose()
      for (const t of Object.values(o.material)) if (t?.isTexture) t.dispose()
      o.material.dispose()
    })
  }
  renderer.dispose()
  return stats
}
