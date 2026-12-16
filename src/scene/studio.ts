import * as T from 'three'

// Softbox lighting in linear space. The synthetic map also provides distinct
// reflections on the collet, brushed sheet metal and door handles.
function lightbox() {
  const w = 512,
    h = 256,
    data = new Float32Array(w * h * 4)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const a = (i / w - 0.5) * Math.PI * 2,
        b = (j / h - 0.5) * Math.PI
      const x = Math.cos(a) * Math.cos(b),
        y = Math.sin(b),
        z = Math.sin(a) * Math.cos(b)
      let intensity = y > 0 ? 0.56 + 0.15 * y : 0.23 + 0.11 * y
      if (Math.abs(y) < 0.09) intensity = 0.065
      if (x < 0 && Math.abs(z) < 0.43 && y > 0.06 && y < 0.71) intensity = 2.5
      if (x > 0 && z > -0.7 && z < 0.73 && y > 0.12 && y < 0.55) intensity = 2.9
      if (z > 0 && Math.abs(x) < 0.27 && y > -0.29 && y < 0.72) intensity = 1.65
      if (z < 0 && Math.abs(x) > 0.36 && Math.abs(x) < 0.56 && y > 0.12 && y < 0.71) intensity = 3.1
      if (y > 0.82 && Math.abs(z) < 0.19) intensity = 4
      if (y < 0.5 && Math.abs(x) > 0.3 && Math.abs(x) < 0.36) intensity *= 0.31
      data.set([intensity * 0.98, intensity, intensity * 1.035, 1], 4 * (j * w + i))
    }
  const map = new T.DataTexture(data, w, h, T.RGBAFormat, T.FloatType)
  map.mapping = T.EquirectangularReflectionMapping
  map.needsUpdate = true
  return map
}

export function studio(scene: T.Scene, renderer: T.WebGLRenderer, software: boolean) {
  const generator = new T.PMREMGenerator(renderer)
  const map = lightbox()
  const env = generator.fromEquirectangular(map)
  generator.dispose()
  map.dispose()
  scene.environment = env.texture
  scene.environmentIntensity = 0.63
  const key = new T.DirectionalLight(0xfff9ee, 1.87)
  key.position.set(-2250, 4770, 3030)
  key.target.position.set(0, 940, 0)
  key.castShadow = true
  key.shadow.mapSize.setScalar(software ? 1024 : 2048)
  Object.assign(key.shadow.camera, {
    left: -1810,
    right: 1810,
    top: 1960,
    bottom: -1960,
    near: 300,
    far: 9300,
  })
  key.shadow.normalBias = 2.3
  key.shadow.bias = -0.00023
  key.shadow.radius = 2.5
  scene.add(key, key.target)
  const fill = new T.DirectionalLight(0xe6f1ff, 0.57)
  fill.position.set(3.5, 2, 2)
  const rim = new T.DirectionalLight(0xe7f0ff, 1.15)
  rim.position.set(1, 3, -4)
  scene.add(fill, rim, new T.HemisphereLight(0xffffff, 0xbbcbdf, 0.42))
  const lamp = new T.PointLight(0xf3faff, 230000, 1210, 2)
  lamp.position.set(-218, 1426, 311)
  scene.add(lamp)
  const otherLamp = new T.PointLight(0xffffff, 104000, 941, 2)
  otherLamp.position.set(386, 1460, -103)
  scene.add(otherLamp)
  const ground = new T.Mesh(
    new T.PlaneGeometry(14000, 14000),
    new T.ShadowMaterial({ opacity: 0.095, color: 0x24344a }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)
  const grid = new T.Mesh(
    new T.PlaneGeometry(25000, 25000),
    new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader:
        'varying vec2 world; void main(){world=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: [
        'varying vec2 world;',
        'float grid(vec2 p) { vec2 a=abs(fract(p-0.5)-0.5)/max(fwidth(p),vec2(.001)); return 1.-min(min(a.x,a.y),1.); }',
        'void main(){',
        'float fade=1.-smoothstep(850.,4200.,length(world));',
        'float line=grid(world/225.)*.165+grid(world/1125.)*.075;',
        'gl_FragColor=vec4(.32,.40,.48,fade*line);}',
      ].join('\n'),
    }),
  )
  grid.rotation.x = -Math.PI / 2
  grid.position.y = 0.4
  grid.renderOrder = -3
  scene.add(grid)
  return { lights: [lamp, otherLamp], dispose: () => env.dispose() }
}
