import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const metal = (color: number, metalness = 0.42, roughness = 0.38) =>
  new T.MeshStandardMaterial({ color, metalness, roughness })
export const m = {
  enamel: metal(0xe9ebeb, 0.18, 0.36),
  ivory: metal(0xf8f9f8, 0.11, 0.42),
  wall: metal(0xcbd2d6, 0.22, 0.5),
  dark: metal(0x42464a, 0.36, 0.36),
  carbon: metal(0x34373a, 0.28, 0.4),
  base: metal(0x4f5357, 0.34, 0.4),
  rubber: metal(0x161a1d, 0.06, 0.65),
  black: metal(0x090c10, 0.05, 0.58),
  red: metal(0xc20b22, 0.22, 0.3),
  blue: metal(0x114695, 0.29, 0.38),
  orange: metal(0xff660c, 0.16, 0.39),
  brass: metal(0xcc9854, 0.8, 0.22),
  steel: metal(0x9da5af, 0.81, 0.29),
  chrome: metal(0xefefee, 0.95, 0.17),
  satin: metal(0xd1d5d9, 0.72, 0.34),
  gunmetal: metal(0x6c737c, 0.82, 0.29),
  cast: metal(0x454d55, 0.57, 0.56),
  vise: metal(0x315472, 0.52, 0.32),
  glass: new T.MeshStandardMaterial({
    color: 0x799ba7,
    transparent: true,
    opacity: 0.135,
    roughness: 0.11,
    metalness: 0.43,
    depthWrite: false,
    side: T.DoubleSide,
  }),
}
export function group(parent: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  parent.add(g)
  g.position.set(x, y, z)
  return g
}
export function mesh(
  parent: T.Object3D,
  material: T.Material,
  geometry: T.BufferGeometry,
  x = 0,
  y = 0,
  z = 0,
) {
  const object = new T.Mesh(geometry, material)
  object.position.set(x, y, z)
  object.castShadow = object.receiveShadow = !material.transparent
  parent.add(object)
  return object
}
export function box(
  parent: T.Object3D,
  material: T.Material,
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
  bevel = 0,
) {
  const geo = bevel ? new RoundedBoxGeometry(w, h, d, 1, bevel) : new T.BoxGeometry(w, h, d)
  return mesh(parent, material, geo, x, y, z)
}
export function cylinder(
  parent: T.Object3D,
  material: T.Material,
  r: number,
  h: number,
  x = 0,
  y = 0,
  z = 0,
  bottom = r,
  n = 32,
) {
  return mesh(parent, material, new T.CylinderGeometry(r, bottom, h, n), x, y, z)
}
export function ring(parent: T.Object3D, material: T.Material, r: number, tube: number, x = 0, y = 0, z = 0) {
  return mesh(parent, material, new T.TorusGeometry(r, tube, 8, 48), x, y, z)
}
export type XYZ = [number, number, number]
export function tube(parent: T.Object3D, material: T.Material, r: number, coords: XYZ[], segments = 32) {
  const curve = new T.CatmullRomCurve3(coords.map((p) => new T.Vector3(...p)))
  return mesh(parent, material, new T.TubeGeometry(curve, segments, r, 12, false))
}
export function bolt(
  parent: T.Object3D,
  x: number,
  y: number,
  z: number,
  r = 5,
  face: 'front' | 'top' | 'right' = 'front',
) {
  const g = group(parent, x, y, z)
  g.rotation.x = face === 'front' ? Math.PI / 2 : 0
  g.rotation.z = face === 'right' ? -Math.PI / 2 : 0
  cylinder(g, m.gunmetal, r * 1.15, r * 0.14, 0, 0, 0, r * 1.15, 12)
  cylinder(g, m.satin, r * 0.84, r * 0.35, 0, r * 0.2, 0, r, 12)
  cylinder(g, m.rubber, r * 0.52, r * 0.05, 0, r * 0.385, 0, r * 0.52, 6)
}
// Extrusions through an X/Y silhouette, centered along Z.
export function profile(
  parent: T.Object3D,
  material: T.Material,
  points: [number, number][],
  depth: number,
  x = 0,
  y = 0,
  z = 0,
  bevel = 0,
) {
  const shape = new T.Shape(points.map((v) => new T.Vector2(...v)))
  shape.closePath()
  const geometry = new T.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: !!bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    bevelThickness: bevel,
  })
  return mesh(parent, material, geometry, x, y, z - depth / 2)
}
export function canvasMap(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  paint(canvas.getContext('2d')!)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}
export function decal(
  parent: T.Object3D,
  map: T.Texture,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  lit = true,
) {
  const mat = lit
    ? new T.MeshStandardMaterial({
        map,
        transparent: true,
        roughness: 0.54,
        metalness: 0.04,
        depthWrite: false,
      })
    : new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false })
  return mesh(parent, mat, new T.PlaneGeometry(w, h), x, y, z)
}
export function contact(
  parent: T.Object3D,
  w: number,
  d: number,
  x: number,
  y: number,
  z: number,
  opacity = 0.48,
  falloff = 0.38,
) {
  const map = canvasMap(128, 128, (c) => {
    const data = c.createImageData(128, 128)
    for (let j = 0; j < 128; j++)
      for (let i = 0; i < 128; i++) {
        const dist = (Math.abs((i - 63.5) / 64) ** 5 + Math.abs((j - 63.5) / 64) ** 5) ** 0.2
        const r = T.MathUtils.clamp((1 - dist) / falloff, 0, 1)
        data.data[(j * 128 + i) * 4 + 3] = 255 * opacity * r * r * (3 - 2 * r)
      }
    c.putImageData(data, 0, 0)
  })
  const shadow = decal(parent, map, w, d, x, y, z, false)
  shadow.rotation.x = -Math.PI / 2
  shadow.renderOrder = -2
  return shadow
}
// Batch each stationary assembly once, keeping moving mechanisms as separate groups.
export function batch(root: T.Group) {
  const bins = new Map<T.Material, T.BufferGeometry[]>()
  root.updateWorldMatrix(true, true)
  const inv = new T.Matrix4().copy(root.matrixWorld).invert()
  root.traverse((child) => {
    if (!(child instanceof T.Mesh)) return
    const geo: T.BufferGeometry = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry
    geo.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, child.matrixWorld))
    if (!bins.has(child.material)) bins.set(child.material, [])
    bins.get(child.material)!.push(geo)
    if (child.geometry !== geo) child.geometry.dispose()
  })
  root.clear()
  for (const [material, geos] of bins) {
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos)
    mesh(root, material, merged)
    if (geos.length > 1) geos.forEach((g) => g.dispose())
  }
}
