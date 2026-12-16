import * as T from 'three'
import {
  group,
  box,
  bolt,
  profile,
  batch,
  cylinder,
  ring,
  m,
  contact,
  mesh,
  metal,
  tube,
  canvasMap,
  decal,
} from './parts'
import { VISE, VF2 } from '../cnc/machine'
import type { Stock } from '../cnc/stock'
import { finishes } from './materials'
import type { Controller } from '../cnc/controller'
import { specLabel } from './labels'

export function stockMesh(parent: T.Group, stock: Stock) {
  const { cols, rows, halfX, halfY, pitchX, pitchY, blank: size } = stock
  const finish = finishes[size.material]
  const metalTop = metal(finish.top, finish.metalness, finish.roughness)
  metalTop.vertexColors = true
  metalTop.flatShading = true
  const geo = new T.BufferGeometry()
  const n = cols * rows
  const vertices = new Float32Array(n * 3)
  const colors = new Float32Array(n * 3).fill(1)

  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col
      vertices[i * 3] = col * pitchX - halfX
      vertices[i * 3 + 2] = halfY - row * pitchY
    }
  const pos = new T.BufferAttribute(vertices, 3).setUsage(T.DynamicDrawUsage)
  const color = new T.BufferAttribute(colors, 3).setUsage(T.DynamicDrawUsage)
  // Keep plain areas of stock as two triangles per tile. Only expand the
  // tiles touched by a cut, including both sides of a shared boundary.
  const tile = 10,
    nx = Math.ceil((cols - 1) / tile),
    ny = Math.ceil((rows - 1) / tile)
  const fine = new Uint8Array(nx * ny)
  const indices = new T.BufferAttribute(new Uint32Array((cols - 1) * (rows - 1) * 6), 1).setUsage(
    T.DynamicDrawUsage,
  )
  geo.setIndex(indices)
  function rebuild() {
    let j = 0
    function quad(i: number, width: number, depth: number) {
      const x = i + width,
        y = i + depth * cols
      indices.array[j++] = i
      indices.array[j++] = x
      indices.array[j++] = y + width
      indices.array[j++] = i
      indices.array[j++] = y + width
      indices.array[j++] = y
    }
    for (let row = 0; row < ny; row++)
      for (let col = 0; col < nx; col++) {
        const i = (row * cols + col) * tile
        const w = Math.min(tile, cols - 1 - col * tile)
        const d = Math.min(tile, rows - 1 - row * tile)
        if (!fine[row * nx + col]) quad(i, w, d)
        else for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) quad(i + y * cols + x, 1, 1)
      }
    geo.setDrawRange(0, j)
    indices.addUpdateRange(0, j)
    indices.needsUpdate = true
  }
  geo.setAttribute('position', pos)
  geo.setAttribute('color', color)
  geo.boundingSphere = new T.Sphere(new T.Vector3(), Math.hypot(halfX, halfY, size.height))
  const top = mesh(parent, metalTop, geo, 0, stock.top, 0)
  // Sides follow edge cuts rather than leaving a solid bounding box behind.
  const border: number[] = []
  for (let x = 0; x < cols - 1; x++) border.push(x)
  for (let y = 0; y < rows - 1; y++) border.push(y * cols + cols - 1)
  for (let x = cols - 1; x > 0; x--) border.push((rows - 1) * cols + x)
  for (let y = rows - 1; y > 0; y--) border.push(y * cols)
  const edges = new T.BufferGeometry()
  const sidePos = new T.BufferAttribute(new Float32Array(border.length * 6), 3)
  const sideIndices: number[] = []
  border.forEach((i, j) => {
    const next = ((j + 1) % border.length) * 2
    sidePos.setXYZ(j * 2, pos.getX(i), 0, pos.getZ(i))
    sidePos.setXYZ(j * 2 + 1, pos.getX(i), -size.height, pos.getZ(i))
    sideIndices.push(j * 2, j * 2 + 1, next, next, j * 2 + 1, next + 1)
  })
  edges.setAttribute('position', sidePos)
  edges.setIndex(sideIndices)
  const side = metal(finish.side, finish.metalness + 0.13, finish.roughness - 0.09)
  side.flatShading = true
  const sides = mesh(parent, side, edges, 0, stock.top, 0)
  const blankMaterial = metalTop.clone()
  blankMaterial.vertexColors = false
  const blank = mesh(parent, blankMaterial, new T.PlaneGeometry(size.width, size.depth), 0, stock.top)
  blank.rotation.x = -Math.PI / 2
  let revision = -1
  function update() {
    if (stock.revision === revision) return
    revision = stock.revision
    top.visible = stock.removed > 0
    blank.visible = !top.visible
    if (!top.visible) {
      stock.consumeDirty()
      return
    }
    const { left, right, top: ymax, bottom } = stock.consumeDirty()
    let added = false
    for (let y = Math.max(0, Math.floor((bottom - 1) / tile)); y < ny && y * tile <= ymax; y++)
      for (let x = Math.max(0, Math.floor((left - 1) / tile)); x < nx && x * tile <= right; x++) {
        if (!fine[y * nx + x]) {
          fine[y * nx + x] = 1
          added = true
        }
      }
    if (added) rebuild()
    // Approximate local occlusion from nearby walls. Revisit the border too
    // when a neighboring pass uncovers a portion of the pocket floor.
    const lo = Math.max(0, bottom - 10),
      hi = Math.min(rows - 1, ymax + 10)
    const h = stock.heights
    for (let row = lo; row <= hi; row++)
      for (let col = Math.max(0, left - 10); col <= Math.min(cols - 1, right + 10); col++) {
        const i = row * cols + col
        const z = h[i]
        pos.setY(i, z)
        if (z >= 0) color.setXYZ(i, 1, 1, 1)
        else {
          let wall = 0
          for (const step of [2, 5, 10]) {
            const invX = 1 / (step * pitchX)
            const invY = 1 / (step * pitchY)
            if (col >= step) wall += T.MathUtils.clamp((h[i - step] - z) * invX, 0, 1)
            if (col < cols - step) wall += T.MathUtils.clamp((h[i + step] - z) * invX, 0, 1)
            if (row >= step) wall += T.MathUtils.clamp((h[i - step * cols] - z) * invY, 0, 1)
            if (row < rows - step) wall += T.MathUtils.clamp((h[i + step * cols] - z) * invY, 0, 1)
          }
          const f = (0.56 + 0.018 * Math.sin(1.9 * row + 0.15 * col)) * (1 - 0.073 * wall)
          color.setXYZ(i, f * 0.83, f * 0.95, f)
        }
      }
    for (const attribute of [pos, color]) {
      attribute.addUpdateRange(lo * cols * 3, (hi - lo + 1) * cols * 3)
      attribute.needsUpdate = true
    }
    border.forEach((i, j) => sidePos.setY(2 * j, stock.heights[i]))
    sidePos.needsUpdate = true
  }
  return {
    stock,
    update,
    dispose() {
      for (const part of [top, blank, sides]) {
        part.removeFromParent()
        part.geometry.dispose()
        part.material.dispose()
      }
    },
    get surface() {
      return top.visible ? top : blank
    },
  }
}
function clampVise(parent: T.Group) {
  const g = group(parent)
  const jaws: T.Group[] = []
  const parallels = group(parent)
  box(g, m.vise, 195, 25, 325, 0, 13, 0, 4)
  box(g, m.gunmetal, 168, 13, 316, 0, 31, 0, 3)
  box(g, m.dark, 104, 8, 316, 0, 39, 0, 2)
  cylinder(g, m.steel, 17, 297, 0, 49, 0).rotation.x = Math.PI / 2
  for (let i = 0; i < 42; i++) cylinder(g, m.gunmetal, 18, 3, 0, 49, 148 - 7 * i).rotation.x = Math.PI / 2
  for (const sign of [-1, 1]) {
    box(g, m.vise, 37, 44, 315, sign * 63, 52, 0, 3)
    box(g, m.satin, 38, 8, 314, sign * 63, 75, 0, 1)
    box(parallels, m.steel, 144, 34, 10, 0, VISE.bed - 17, sign * 42, 1)
    const jaw = group(parent)
    jaws.push(jaw)
    box(jaw, m.vise, 174, 62, 67, 0, 97, sign * 51, 5)
    box(jaw, m.gunmetal, VISE.jawWidth, 52, 19, 0, 103, sign * 9.5, 1.4)
    box(jaw, m.satin, 185, 3, 18, 0, VISE.bed + VISE.grip - 1.5, sign * 9.5, 1)
    for (const x of [-64, 64]) {
      cylinder(jaw, m.rubber, 8, 3, x, 127.7, sign * 47)
      bolt(jaw, x, 129, sign * 47, 6, 'top')
    }
    for (const x of [-1, 1]) {
      box(g, m.cast, 39, 13, 36, x * 109, 24, sign * 125, 2)
      cylinder(g, m.steel, 8.5, 32, x * 114, 16, sign * 125)
      cylinder(g, m.gunmetal, 13, 5, x * 114, 33, sign * 125)
      cylinder(g, m.chrome, 11, 10, x * 114, 39, sign * 125, 11, 6)
      bolt(g, x * 114, 44, sign * 125, 5, 'top')
    }
  }
  box(g, m.vise, 127, 56, 37, 0, 49, 145, 7)
  cylinder(g, m.gunmetal, 24, 17, 0, 50, 165).rotation.x = Math.PI / 2
  cylinder(g, m.chrome, 18, 15, 0, 50, 176).rotation.x = Math.PI / 2
  cylinder(g, m.steel, 12, 25, 0, 50, 194, 12, 6).rotation.x = Math.PI / 2
  ring(g, m.black, 16, 0.9, 0, 50, 184)
  box(jaws[1], m.rubber, 69, 20, 1, 32, 100, 85)
  decal(
    jaws[1],
    canvasMap(256, 70, (c) => {
      c.fillStyle = 'white'
      c.font = 'bold italic 46px sans-serif'
      c.fillText('PRECISION', 8, 53, 240)
    }),
    65,
    16,
    32,
    100,
    86,
    false,
  )
  contact(g, 277, 429, 0, 1, 0, 0.56, 0.38)
  const shadow = contact(parent, 203, 145, 0, 80, 0, 0.57, 0.38)
  batch(g)
  jaws.forEach(batch)
  return (s: Controller) => {
    const half = s.stock.halfY
    const gap = half + (s.viseOpen ? VISE.gap : 0)
    jaws[0].position.z = -gap
    jaws[1].position.z = gap
    parallels.children[0].position.z = 8 - half
    parallels.children[1].position.z = half - 8
    shadow.scale.z = (s.stock.blank.depth + 45) / 145
  }
}
export function table(parent: T.Group, stock: Stock) {
  const cross = group(parent, 0, VF2.tableHeight, 0)
  const slide = group(cross)
  const body = group(slide)
  const { width: w, depth: d } = VF2.table
  box(body, m.cast, w - 6, 88, d - 4, 0, -76, 0, 5)
  box(body, m.gunmetal, w, 24, d, 0, -37, 0, 2)
  box(body, m.black, w - 1, 14, d, 0, -25, 0)
  const rails = [-184, -133, -117, -8, 8, 117, 133, 184]
  for (let i = 0; i < 8; i += 2) {
    const size = rails[i + 1] - rails[i],
      z = (rails[i + 1] + rails[i]) / 2
    box(body, m.satin, w, 17, size, 0, -8.5, z, 1.1)
    box(body, m.steel, w, 12, size - 10, 0, -22.5, z)
  }
  for (const z of [-125, 0, 125]) box(body, m.rubber, w - 1, 4, 19, 0, -26, z)
  box(body, m.steel, w, 85, 8, 0, -65, d / 2, 1)
  for (let i = 0; i < 8; i++) bolt(body, i * 122 - 427, -68, d / 2 + 4, 6)
  for (const sign of [-1, 1]) {
    box(body, m.steel, 216, 96, 381, sign * 565, -65, 0, 4)
    box(body, m.satin, 227, 11, 385, sign * 566, -17, 0, 2)
    for (let i = 0; i < 6; i++) {
      bolt(body, sign * 662, -11, i * 65 - 162, 5, 'top')
      bolt(body, sign * 466, -11, i * 65 - 162, 5, 'top')
    }
    box(body, m.gunmetal, 375, 14, 381, sign * 278, -115, 0, 4)
  }
  const saddle = group(cross)
  profile(
    saddle,
    m.cast,
    [
      [-368, -132],
      [368, -132],
      [271, -263],
      [-271, -263],
    ],
    426,
    0,
    0,
    0,
    7,
  )
  box(saddle, m.dark, 742, 18, 440, 0, -125, 0, 4)
  box(saddle, m.satin, 605, 36, 24, 0, -168, 220, 1)
  for (const sign of [-1, 1]) {
    const cover = group(saddle, 0, -171, sign * 251)
    box(cover, m.steel, 528, 15, 102, 0, 0, 0, 2)
    box(cover, m.gunmetal, 524, 18, 26, 0, -14, sign * 44, 2)
    box(cover, m.satin, 528, 24, 6, 0, -6, sign * 51, 1)
    for (const x of [-234, 234]) bolt(cover, x, -8, 55)
  }
  box(saddle, m.dark, 222, 111, 200, 0, -217, 282, 14)
  tube(saddle, m.rubber, 15, [
    [343, -165, 153],
    [271, -176, 355],
    [97, -180, 308],
  ])
  batch(saddle)
  batch(body)
  const vise = clampVise(slide)
  let sync = stockMesh(slide, stock)
  return {
    slide,
    get surface() {
      return sync.surface
    },
    update(s: Controller) {
      const p = s.physical
      cross.position.z = p.y
      slide.position.x = -p.x
      vise(s)
      if (s.stock !== sync.stock) {
        sync.dispose()
        sync = stockMesh(slide, s.stock)
      }
      sync.update()
    },
  }
}

export function interior(parent: T.Group) {
  const base = group(parent)
  box(base, m.cast, 1970, 111, 899, 0, 427, 16, 11)
  box(base, m.gunmetal, 694, 177, 818, 0, 491, -74, 14)
  for (const sign of [-1, 1]) {
    box(base, m.steel, 42, 39, 843, sign * 221, 575, -37, 2)
    box(base, m.wall, 844, 1300, 30, sign * 730, 1124, -459, 6)
    const slope = box(base, m.steel, 525, 27, 1050, sign * 853, 535, 38, 2)
    slope.rotation.z = sign * 0.34
    box(base, m.dark, 70, 1290, 83, sign * 341, 1131, -437, 3)
    box(base, m.chrome, 22, 1286, 6, sign * 317, 1130, -393, 2)
    for (let i = 0; i < 16; i++) bolt(base, sign * 336, 572 + i * 78, -394, 5)
  }
  box(base, m.dark, 596, 1586, 68, 0, 1331, -436, 3)
  for (let i = 0; i < 22; i++) {
    const y = 596 + 67 * i
    box(base, m.gunmetal, 598, 70, 36, 0, y, -401 + i * 0.7, 2)
    box(base, m.steel, 601, 63, 20, 0, y + 2, -387 + i * 0.7, 1)
    box(base, m.satin, 600, 5, 18, 0, y + 31, -380 + i * 0.7, 1)
  }
  decal(base, specLabel(), 79, 132, 668, 1315, -441)
  box(base, m.wall, 145, 165, 115, 927, 1513, -325, 6)
  for (const sign of [-1, 1]) {
    box(base, m.gunmetal, 345, 44, 49, sign * 724, 1504, -403, 6)
    box(base, new T.MeshBasicMaterial({ color: 0xfcffff }), 324, 35, 23, sign * 724, 1500, -376, 7)
  }
  batch(base)
  const auger = group(parent, -3, 464, 489)
  cylinder(auger, m.gunmetal, 30, 2100).rotation.z = Math.PI / 2
  const helix = new T.CatmullRomCurve3(
    Array.from(
      { length: 420 },
      (_, i) => new T.Vector3(i * 5 - 1050, Math.cos(i * 0.32) * 44, Math.sin(i * 0.32) * 44),
    ),
  )
  mesh(auger, m.steel, new T.TubeGeometry(helix, 520, 8, 7))
  return auger
}
