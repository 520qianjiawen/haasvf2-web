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
import { STOCK, VF2 } from '../cnc/machine'
import { COLS, ROWS, PITCH, HALF_X, HALF_Y } from '../cnc/stock'
import type { Controller } from '../cnc/controller'
import { specLabel } from './labels'

function stockMesh(parent: T.Group) {
  const metalTop = metal(0xaeb8c3, 0.56, 0.46)
  metalTop.vertexColors = true
  metalTop.flatShading = true
  const geo = new T.BufferGeometry()
  const n = COLS * ROWS
  const vertices = new Float32Array(n * 3)
  const colors = new Float32Array(n * 3).fill(1)

  for (let row = 0; row < ROWS; row++)
    for (let col = 0; col < COLS; col++) {
      const i = row * COLS + col
      vertices[i * 3] = col * PITCH - HALF_X
      vertices[i * 3 + 2] = HALF_Y - row * PITCH
    }
  const pos = new T.BufferAttribute(vertices, 3).setUsage(T.DynamicDrawUsage)
  const color = new T.BufferAttribute(colors, 3).setUsage(T.DynamicDrawUsage)
  // Keep plain areas of stock as two triangles per tile. Only expand the
  // tiles touched by a cut, including both sides of a shared boundary.
  const tile = 10,
    nx = (COLS - 1) / tile,
    ny = (ROWS - 1) / tile
  const fine = new Uint8Array(nx * ny)
  const indices = new T.BufferAttribute(new Uint32Array((COLS - 1) * (ROWS - 1) * 6), 1).setUsage(
    T.DynamicDrawUsage,
  )
  geo.setIndex(indices)
  function rebuild() {
    let j = 0
    function quad(i: number, span: number) {
      const x = i + span,
        y = i + span * COLS
      indices.array[j++] = i
      indices.array[j++] = x
      indices.array[j++] = y + span
      indices.array[j++] = i
      indices.array[j++] = y + span
      indices.array[j++] = y
    }
    for (let row = 0; row < ny; row++)
      for (let col = 0; col < nx; col++) {
        const i = (row * COLS + col) * tile
        if (!fine[row * nx + col]) quad(i, tile)
        else for (let y = 0; y < tile; y++) for (let x = 0; x < tile; x++) quad(i + y * COLS + x, 1)
      }
    geo.setDrawRange(0, j)
    indices.addUpdateRange(0, j)
    indices.needsUpdate = true
  }
  geo.setAttribute('position', pos)
  geo.setAttribute('color', color)
  geo.boundingSphere = new T.Sphere(new T.Vector3(), 110)
  const top = mesh(parent, metalTop, geo, 0, STOCK.top, 0)
  // Sides follow edge cuts rather than leaving a solid bounding box behind.
  const border: number[] = []
  for (let x = 0; x < COLS - 1; x++) border.push(x)
  for (let y = 0; y < ROWS - 1; y++) border.push(y * COLS + COLS - 1)
  for (let x = COLS - 1; x > 0; x--) border.push((ROWS - 1) * COLS + x)
  for (let y = ROWS - 1; y > 0; y--) border.push(y * COLS)
  const edges = new T.BufferGeometry()
  const sidePos = new T.BufferAttribute(new Float32Array(border.length * 6), 3)
  const sideIndices: number[] = []
  border.forEach((i, j) => {
    const next = ((j + 1) % border.length) * 2
    sidePos.setXYZ(j * 2, pos.getX(i), 0, pos.getZ(i))
    sidePos.setXYZ(j * 2 + 1, pos.getX(i), -STOCK.height, pos.getZ(i))
    sideIndices.push(j * 2, j * 2 + 1, next, next, j * 2 + 1, next + 1)
  })
  edges.setAttribute('position', sidePos)
  edges.setIndex(sideIndices)
  const aluminum = metal(0xbdc6d1, 0.69, 0.37)
  aluminum.flatShading = true
  mesh(parent, aluminum, edges, 0, STOCK.top, 0)
  const blankMaterial = metalTop.clone()
  blankMaterial.vertexColors = false
  const blank = mesh(parent, blankMaterial, new T.PlaneGeometry(STOCK.width, STOCK.depth), 0, STOCK.top)
  blank.rotation.x = -Math.PI / 2
  let revision = -1
  function update(s: Controller) {
    const stock = s.stock
    if (stock.revision === revision) return
    revision = stock.revision
    top.visible = stock.removed > 0
    blank.visible = !top.visible
    if (!top.visible) {
      stock.consumeDirty()
      fine.fill(0)
      for (let i = 0; i < pos.count; i++) pos.setY(i, 0)
      border.forEach((_, j) => sidePos.setY(2 * j, 0))
      sidePos.needsUpdate = true
      color.array.fill(1)
      pos.clearUpdateRanges()
      color.clearUpdateRanges()
      pos.addUpdateRange(0, pos.count * 3)
      color.addUpdateRange(0, color.count * 3)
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
      hi = Math.min(ROWS - 1, ymax + 10)
    const h = stock.heights
    for (let row = lo; row <= hi; row++)
      for (let col = Math.max(0, left - 10); col <= Math.min(COLS - 1, right + 10); col++) {
        const i = row * COLS + col
        const z = h[i]
        pos.setY(i, z)
        if (z >= 0) color.setXYZ(i, 1, 1, 1)
        else {
          let wall = 0
          for (const step of [2, 5, 10]) {
            const inv = 1 / (step * PITCH)
            if (col >= step) wall += T.MathUtils.clamp((h[i - step] - z) * inv, 0, 1)
            if (col < COLS - step) wall += T.MathUtils.clamp((h[i + step] - z) * inv, 0, 1)
            if (row >= step) wall += T.MathUtils.clamp((h[i - step * COLS] - z) * inv, 0, 1)
            if (row < ROWS - step) wall += T.MathUtils.clamp((h[i + step * COLS] - z) * inv, 0, 1)
          }
          const f = (0.56 + 0.018 * Math.sin(1.9 * row + 0.15 * col)) * (1 - 0.073 * wall)
          color.setXYZ(i, f * 0.83, f * 0.95, f)
        }
      }
    for (const attribute of [pos, color]) {
      attribute.addUpdateRange(lo * COLS * 3, (hi - lo + 1) * COLS * 3)
      attribute.needsUpdate = true
    }
    border.forEach((i, j) => sidePos.setY(2 * j, stock.heights[i]))
    sidePos.needsUpdate = true
  }
  return {
    update,
    get surface() {
      return top.visible ? top : blank
    },
  }
}
function clampVise(parent: T.Group) {
  const g = group(parent)
  box(g, m.vise, 195, 25, 325, 0, 13, 0, 4)
  box(g, m.gunmetal, 168, 13, 316, 0, 31, 0, 3)
  box(g, m.dark, 104, 8, 316, 0, 39, 0, 2)
  cylinder(g, m.steel, 17, 297, 0, 49, 0).rotation.x = Math.PI / 2
  for (let i = 0; i < 42; i++) cylinder(g, m.gunmetal, 18, 3, 0, 49, 148 - 7 * i).rotation.x = Math.PI / 2
  for (const sign of [-1, 1]) {
    box(g, m.vise, 37, 44, 315, sign * 63, 52, 0, 3)
    box(g, m.satin, 38, 8, 314, sign * 63, 75, 0, 1)
    box(g, m.steel, 144, 34, 10, 0, 95, sign * 42, 1)
    box(g, m.vise, 174, 62, 67, 0, 97, sign * 101, 5)
    box(g, m.gunmetal, 189, 52, 19, 0, 103, sign * 59.5, 1.4)
    box(g, m.satin, 185, 3, 18, 0, 128.5, sign * 59.5, 1)
    for (const x of [-64, 64]) {
      cylinder(g, m.rubber, 8, 3, x, 127.7, sign * 97)
      bolt(g, x, 129, sign * 97, 6, 'top')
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
  box(g, m.rubber, 69, 20, 1, 32, 100, 135)
  decal(
    g,
    canvasMap(256, 70, (c) => {
      c.fillStyle = 'white'
      c.font = 'bold italic 46px sans-serif'
      c.fillText('PRECISION', 8, 53, 240)
    }),
    65,
    16,
    32,
    100,
    136,
    false,
  )
  contact(g, 277, 429, 0, 1, 0, 0.56, 0.38)
  contact(g, 203, 145, 0, 80, 0, 0.57, 0.38)
  batch(g)
}
export function table(parent: T.Group) {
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
  clampVise(slide)
  const sync = stockMesh(slide)
  return {
    slide,
    get surface() {
      return sync.surface
    },
    update(s: Controller) {
      const p = s.physical
      cross.position.z = p.y
      slide.position.x = -p.x
      sync.update(s)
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
