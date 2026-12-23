async () => {
  const B = await import('/engine.js')
  const {Vector3} = B
  const manifest = await (await fetch('/facades.json')).json()
  const stats = { modules: 0, frames: 0, thresholds: 0, sharedEdges: 0 }
  const engine=new B.Engine(document.createElement('canvas'))
  engine.setSize(400,240)
  const endpoints = new Map()
  // Compare vertices from the indexed primitives actually loaded by Babylon.js.
  const key = v => v.map(n => Math.round(n*1000)).join('/')
  for (const tile of manifest.tiles) {
    if (!tile.walls.length) continue
    const scene=new B.Scene(engine)
    scene.useRightHandedSystem=true
    const camera=new B.FreeCamera('check',Vector3.Zero(),scene)
    new B.HemisphericLight('sky',Vector3.Up(),scene)
    const center=new Vector3(...tile.walls[0].baseLocal)
    const levels=[]
    for (const name of ['near','far']) {
      const model=await B.LoadAssetContainerAsync('/'+tile.lods[name].path,scene)
      const meshes=model.meshes.filter(m=>m.getTotalVertices())
      levels.push(model)
      if (meshes.length !== tile.lods[name].primitives) throw Error('Missing primitives')
      for (const wall of tile.walls) {
        const points = new Set()
        for (const {primitive, firstTriangle, count} of wall.ranges[name]) {
          const indices=meshes[primitive].getIndices(),positions=meshes[primitive].getVerticesData('position')
          for(let j=3*firstTriangle;j<3*(firstTriangle+count);j++){
            points.add(key(Array.from(positions.slice(3*indices[j],3*indices[j]+3))))
          }
        }
        const base = new Vector3(...wall.baseLocal)
        const u = new Vector3(...wall.right), normal = u.clone().cross(new Vector3(0,1,0))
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
            const v = base.add(u.scale(x+dx)).add(normal.scale(name==='near'?-.13:0))
            v.y += y+dy
            checkPoint(v.asArray())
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
              if (edge.some((v,j) => Vector3.Distance(new Vector3(...v),new Vector3(...prev[j])) > .002))
                throw Error('Detached adjacent module '+id)
              stats.sharedEdges++
            }
            endpoints.set(id,edge)
          }
        }
      }

    }
    for(const distance of [9,60,9]){
      camera.position.copyFrom(center.add(new Vector3(0,4,distance)))
      camera.setTarget(center.add(new Vector3(0,4,0)))
      const current=Vector3.Distance(camera.position,center)<40?0:1
      levels[1-current].removeAllFromScene()
      levels[current].addAllToScene()
      for(const mesh of scene.meshes)mesh.alwaysSelectAsActiveMesh=true
      await scene.whenReadyAsync()
      scene.render()
      const expected=tile.lods[distance<40?'near':'far'].triangles
      if(scene.getActiveIndices()/3!==expected)throw Error('Wrong triangle count')
      stats.frames++
    }
    scene.dispose()
  }
  engine.dispose()
  return stats
}
