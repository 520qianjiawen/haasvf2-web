import * as T from 'three'
import {
  group,
  box,
  profile,
  cylinder,
  bolt,
  decal,
  m,
  batch,
  tube,
  contact,
  metal,
  ring,
  canvasMap,
  type XYZ,
} from './parts'
import { modelBadge, warnings, specLabel, emblem } from './labels'
import { cabinetKeys, cabinetMonitor, type MachineState } from './monitor'

// Soft occlusion at joints where the narrow overhangs are sub-pixel from afar.
function shadowBelow(g: T.Group, w: number, h: number, x: number, y: number, z: number, alpha = 0.56) {
  const map = canvasMap(128, 64, (c) => {
    const image = c.createImageData(128, 64)
    for (let row = 0; row < 64; row++)
      for (let col = 0; col < 128; col++) {
        const a = Math.min(1, Math.min(127 - col, col) / (2 + row * 0.16))
        image.data[(row * 128 + col) * 4 + 3] = 255 * alpha * (1 - row / 64) ** 2.2 * a
      }
    c.putImageData(image, 0, 0)
  })
  return decal(g, map, w, h, x, y - h / 2, z, false)
}
function windowFilm(g: T.Group, x: number, y: number, z: number, w: number, h: number) {
  const map = canvasMap(512, 512, (c) => {
    const edge = c.createRadialGradient(252, 249, 145, 252, 249, 335)
    edge.addColorStop(0, '#22476200')
    edge.addColorStop(1, '#0615216e')
    c.fillStyle = edge
    c.fillRect(0, 0, 512, 512)
    const shine = c.createLinearGradient(0, 0, 510, 265)
    ;[
      [0, '#c8e2ef28'],
      [0.16, '#e4f6ff29'],
      [0.17, '#e5f6ff08'],
      [0.4, '#fff0'],
      [0.61, '#e9faff12'],
      [0.615, '#e9faff26'],
      [0.71, '#e9faff26'],
      [0.72, '#e9faff00'],
      [1, '#e9faff0a'],
    ].forEach(([a, b]) => shine.addColorStop(Number(a), String(b)))
    c.fillStyle = shine
    c.fillRect(0, 0, 512, 512)
    const seal = c.createLinearGradient(0, 0, 0, 80)
    seal.addColorStop(0, '#04151c99')
    seal.addColorStop(1, '#19202b00')
    c.fillStyle = seal
    c.fillRect(0, 0, 512, 80)
  })
  decal(g, map, w, h, x, y, z, false)
}
function plinth(parent: T.Group) {
  const g = group(parent)
  profile(
    g,
    m.base,
    [
      [-1140, 544],
      [1140, 544],
      [1140, 242],
      [1071, 128],
      [-1071, 128],
      [-1140, 242],
    ],
    1200,
    0,
    0,
    112,
    4,
  )
  box(g, m.carbon, 2150, 64, 1090, 0, 121, 98, 8)
  box(g, m.rubber, 2280, 4, 1170, 0, 546, 111)
  for (const sign of [-1, 1]) {
    for (const z of [-370, 490]) {
      cylinder(g, m.gunmetal, 36, 64, sign * 848, 40, z, 75)
      cylinder(g, m.rubber, 75, 14, sign * 848, 7, z)
      cylinder(g, m.steel, 26, 80, sign * 848, 92, z)
      cylinder(g, m.gunmetal, 40, 20, sign * 848, 67, z, 40, 6)
    }
    box(g, m.rubber, 3, 382, 2, sign * 569, 355, 716)
    box(g, m.rubber, 286, 95, 5, sign * 420, 270, 717, 2)
    box(g, m.base, 280, 90, 6, sign * 420, 269, 721, 3)
    for (const x of [-120, 120]) bolt(g, sign * 420 + x, 289, 725, 5)
    box(g, m.dark, 1135, 5, 6, sign * 568, 237, 716)
  }
  // Casting, column and the cabinet on the back.
  box(g, m.cast, 1010, 455, 1050, 0, 347, -643, 36)
  box(g, m.dark, 675, 1640, 580, 0, 1335, -728, 18)
  box(g, m.base, 486, 1350, 365, 0, 1577, -620, 10)
  box(g, m.enamel, 910, 1325, 232, 60, 1122, -1060, 12)
  box(g, m.wall, 888, 1296, 17, 60, 1122, -1184, 4)
  box(g, m.dark, 136, 420, 38, 388, 1256, -1204, 8)
  box(g, m.red, 51, 130, 42, 388, 1250, -1240, 5)
  for (let i = 0; i < 18; i++) box(g, m.dark, 316, 7, 2, -150, 1435 + 13 * i, -1194)
  for (const x of [-288, 288]) {
    cylinder(g, m.satin, 40, 190, x, 106, -977)
    cylinder(g, m.rubber, 40, 14, x, 7, -977)
  }
  batch(g)
}
function side(g: T.Group, sign: number) {
  const panel = group(g, sign * 1121, 0, 88)
  panel.rotation.y = (sign * Math.PI) / 2
  box(panel, m.enamel, 1145, 263, 46, 0, 680, 0, 5)
  box(panel, m.enamel, 1145, 365, 46, 0, 1596, 0, 5)
  for (const s of [-1, 1]) {
    box(panel, m.enamel, 229, 617, 46, s * 458, 1112, 0, 5)
    box(panel, m.rubber, 12, 611, 7, s * 341, 1112, 23, 3)
    for (const y of [724, 1009, 1294, 1579, 1727]) bolt(panel, s * 536, y, 24, 6)
  }
  box(panel, m.glass, 678, 615, 12, 0, 1112, 10, 3)
  windowFilm(panel, 0, 1112, 17, 676, 595)
  for (const y of [809, 1414]) {
    box(panel, m.dark, 693, 24, 32, 0, y, 17, 5)
    box(panel, m.satin, 683, 4, 24, 0, y + 11, 31)
  }
  box(panel, m.satin, 674, 50, 14, 0, 1356, 31, 4)
  tube(panel, m.chrome, 10, [
    [-144, 1356, 35],
    [-138, 1356, 72],
    [-90, 1356, 84],
    [90, 1356, 84],
    [138, 1356, 72],
    [144, 1356, 35],
  ])
  for (const x of [-148, 148]) bolt(panel, x, 1356, 44, 12)
  box(panel, m.satin, 1144, 18, 51, 0, 1771, 0, 4)
  box(panel, m.glass, 849, 452, 7, -sign * 92, 2004, -19, 2)
  for (const z of [-415, 415]) {
    const x = z - sign * 92
    box(panel, m.gunmetal, 6, 438, 4, x, 2008, -19)
    box(panel, m.satin, 46, 116, 19, x, 1813, -8, 4)
    bolt(panel, x, 1837, 3, 7)
  }
  box(panel, m.gunmetal, 840, 6, 6, -sign * 92, 2231, -18)
  for (const y of [1710, 1751]) for (const x of [-376, 0, 316]) bolt(panel, x, y, 25)
}

function frontSides(g: T.Group) {
  for (const sign of [-1, 1]) {
    box(g, m.enamel, 573, 1228, 156, sign * 857, 1162, 574, 5)
    box(g, m.enamel, 570, 205, 1020, sign * 855, 1675, 19, 6)
    box(g, m.enamel, 560, 180, 190, sign * 859, 700, 605, 5)
    box(g, m.satin, 25, 1132, 103, sign * 582, 1165, 578, 4)
    for (const x of [620, 1107]) for (const y of [616, 1005, 1394, 1727]) bolt(g, sign * x, y, 653, 5.5)
  }
  box(g, m.dark, 1141, 262, 113, 0, 677, 656, 5)
  box(g, m.satin, 1146, 36, 143, 0, 804, 647, 3)
  box(g, m.gunmetal, 1148, 9, 53, 0, 824, 654, 2)
  box(g, m.carbon, 1192, 90, 110, 0, 1734, 587, 4)
  box(g, m.base, 1176, 12, 147, 0, 1714, 585, 2)
  box(g, m.dark, 1182, 35, 63, 0, 1765, 630, 3)
  for (const sign of [-1, 1]) {
    const x = sign * 516
    box(g, m.red, 79, 97, 37, x, 1779, 644, 6)
    box(g, m.rubber, 50, 56, 6, x, 1786, 665, 4)
    box(g, m.dark, 51, 36, 13, x, 1775, 670, 2)
    for (const a of [-16, 16]) bolt(g, x + a, 1768, 677, 5)
    for (let i = 0; i < 3; i++) bolt(g, sign * (62 + i * 156), 1753, 663)
  }
  shadowBelow(g, 502, 145, -865, 1357, 654, 0.53)
  shadowBelow(g, 533, 200, -865, 936, 654, 0.55)
  shadowBelow(g, 465, 249, 891, 1108, 654, 0.48)
  shadowBelow(g, 439, 93, 876, 797, 654)
  shadowBelow(g, 1137, 66, 0, 787, 715)
  // VF badge, socket shelf and inspection shelves.
  decal(g, modelBadge(), 353, 208, -890, 1618, 654)
  decal(g, specLabel(), 134, 203, -982, 1130, 654)
  decal(g, warnings(), 213, 191, -790, 1136, 654)
  decal(g, warnings(2), 71, 55, -636, 868, 654)
  box(g, m.enamel, 494, 68, 235, -865, 1386, 764, 6)
  for (let i = 0; i < 5; i++)
    for (const z of [720, 820]) {
      const x = -1048 + i * 92
      cylinder(g, m.steel, 36, 4, x, 1422, z)
      cylinder(g, m.rubber, 30, 6, x, 1423, z)
      if ((i === 0 || i === 2 || i === 3) && z === 820) {
        cylinder(g, m.gunmetal, 31, 23, x, 1434, z)
        cylinder(g, m.chrome, 27, 10, x, 1449, z)
        cylinder(g, m.steel, 13, 49, x, 1477, z, 22)
        cylinder(g, m.black, 9, 6, x, 1502, z)
      }
    }
  for (const y of [670, 934]) {
    const shelf = group(g, -865, y, 792)
    if (y === 670) shelf.rotation.x = 0.12
    box(shelf, y === 670 ? m.enamel : m.satin, 511, 25, 294, 0, 0, 0, 4)
    box(shelf, m.enamel, 504, 19, 10, 0, 16, 143, 2)
    for (const side of [-1, 1]) {
      const wall = profile(
        shelf,
        m.enamel,
        [
          [-142, 0],
          [142, 0],
          [142, 146],
          [80, 146],
          [-142, 20],
        ],
        7,
        side * 251,
        6,
        0,
        2,
      )
      wall.rotateY(Math.PI / 2)
    }
  }
  // Tool rack below the console.
  box(g, m.satin, 466, 20, 125, 865, 798, 704, 4)
  for (let i = 0; i < 8; i++) {
    cylinder(g, m.dark, 16, 4, 674 + 55 * i, 809, 722)
    box(g, m.dark, 21, 4, 48, 674 + 55 * i, 809, 743)
  }
  const mallet = group(g, 742, 790, 760)
  cylinder(mallet, m.steel, 10, 159, 0, -29, 0)
  cylinder(mallet, m.rubber, 16, 152, 0, -120, 0)
  cylinder(mallet, m.gunmetal, 30, 116, 0, 37, 0).rotation.z = Math.PI / 2
  for (const x of [-56, 56]) cylinder(mallet, m.ivory, 28, 22, x, 37, 0).rotation.z = Math.PI / 2
  tube(g, m.rubber, 9, [
    [655, 1036, 743],
    [650, 888, 796],
    [620, 500, 817],
    [674, 426, 832],
    [729, 523, 805],
    [720, 846, 754],
  ])
  tube(g, m.red, 13, [
    [1036, 836, 730],
    [1032, 767, 749],
    [1030, 690, 761],
    [1037, 613, 772],
  ])
  cylinder(g, m.chrome, 10, 124, 1035, 849, 739)
}

function makeDoor(parent: T.Group, sign: number) {
  const d = group(parent)
  const x = sign * 287
  box(d, m.glass, 477, 743, 11, sign * 286, 1266, 611, 4)
  windowFilm(d, sign * 300, 1261, 618, 434, 689)
  box(d, m.dark, 559, 82, 45, x, 1650, 604, 6)
  box(d, m.carbon, 561, 93, 52, x, 868, 610, 6)
  box(d, m.dark, 76, 865, 49, sign * 43, 1253, 610, 5)
  box(d, m.dark, 54, 836, 49, sign * 545, 1251, 610, 4)
  for (const y of [918, 1604]) box(d, m.rubber, 456, 12, 24, x + sign * 13, y, 612, 2)
  for (const t of [87, 513]) box(d, m.rubber, 13, 697, 19, sign * t, 1261, 615, 3)
  box(d, m.black, 8, 874, 43, sign * 5, 1256, 603)
  const handle = sign * 49
  for (const y of [989, 1291]) {
    cylinder(d, m.carbon, 29, 17, handle, y, 641).rotation.x = Math.PI / 2
    cylinder(d, m.chrome, 25, 12, handle, y, 652).rotation.x = Math.PI / 2
  }
  tube(d, m.chrome, 17, [
    [handle, 989, 646],
    [handle, 989, 703],
    [handle, 1011, 728],
    [handle, 1064, 728],
    [handle, 1219, 728],
    [handle, 1269, 728],
    [handle, 1291, 703],
    [handle, 1291, 646],
  ])
  for (const t of [47, 536]) for (const y of [853, 1673]) bolt(d, sign * t, y, 638, 6)
  batch(d)
  d.userData.action = 'door'
  return d
}

function machinePanel(parent: T.Group) {
  const g = group(parent, 950, 1424, 918)
  g.rotation.y = -0.1
  box(g, m.wall, 456, 616, 212, 0, -48, -141, 8)
  box(g, m.satin, 456, 492, 44, 0, 0, -20, 6)
  box(g, m.gunmetal, 464, 499, 17, 0, 0, -49, 6)
  box(g, m.satin, 456, 115, 214, 0, -304, -110, 4)
  box(g, m.dark, 101, 12, 11, 0, -298, 0, 6)
  box(g, m.black, 302, 223, 16, 54, 107, 7, 6)
  box(g, m.satin, 130, 69, 229, 98, 181, -338, 6)
  for (const x of [-217, 217]) for (const y of [-230, -137, 97, 232]) bolt(g, x, y, 4)
  const face = canvasMap(192, 192, (c) => {
    c.beginPath()
    c.arc(93, 98, 82, 0, 2 * Math.PI)
    c.fillStyle = '#a20016'
    c.fill()
    c.strokeStyle = '#60656a'
    c.lineWidth = 10
    c.stroke()
    emblem(c, 0, 35, 182)
  })
  decal(g, face, 85, 85, -162, 195, 5)
  const button = (x: number, y: number, r: number, mat: T.Material) => {
    cylinder(g, m.chrome, r + 5, 11, x, y, 9).rotation.x = Math.PI / 2
    cylinder(g, mat, r, 14, x, y, 15).rotation.x = Math.PI / 2
  }
  const green = metal(0x169757, 0.3, 0.28)
  for (const y of [113, -211]) {
    button(-188, y, 13, green)
    button(-131, y, 13, m.red)
  }
  cylinder(g, metal(0xffc824, 0.1), 32, 15, -161, 30, 13).rotation.x = Math.PI / 2
  button(-161, -93, 38, m.satin)
  ring(g, m.gunmetal, 32, 3, -161, -93, 23)
  decal(g, cabinetKeys(), 307, 199, 56, -132, 5)
  for (let i = 0; i < 3; i++) cylinder(g, m.gunmetal, 27, 13, 171, 254 + i * 13, -78)
  const beacon = new T.MeshStandardMaterial({ color: 0x4da778, emissive: 0x17ef80, emissiveIntensity: 0.85 })
  cylinder(g, beacon, 27, 62, 171, 315, -78)
  cylinder(g, m.satin, 27, 8, 171, 349, -78)
  // Coiled cord and hook.
  const points: XYZ[] = []
  for (let j = 0; j < 134; j++) points.push([-248 + Math.cos(j) * 7, 72 - j * 3, -10 + Math.sin(j) * 7])
  tube(g, m.rubber, 3, points, 180)
  box(g, m.dark, 36, 150, 55, -245, 152, -39, 12)
  batch(g)
  g.userData.action = 'panel'
  const stop = group(g, -161, 30)
  cylinder(stop, m.red, 24, 36, 0, 0, 35).rotation.x = Math.PI / 2
  ring(stop, m.red, 20, 4, 0, 0, 53)
  batch(stop)
  const handle = group(g, -161, -93)
  cylinder(handle, m.chrome, 6, 31, -18, -18, 39).rotation.x = Math.PI / 2
  const lcd = cabinetMonitor()
  decal(g, lcd.map, 284, 207, 54, 107, 16, false)
  return (s: MachineState) => {
    const color = !s.powered
      ? 0x000000
      : s.alarm || s.emergency
        ? 0xff2211
        : s.status === 'hold'
          ? 0xff981a
          : 0x00cb48
    beacon.emissive.setHex(color)
    beacon.color.setHex(s.powered ? color : 0x6b777a)
    stop.position.z = s.emergency ? -12 : 0
    handle.rotation.z = (-s.wheel * Math.PI) / 50
    lcd.update(s)
  }
}

export function enclosure(parent: T.Group) {
  const g = group(parent)
  const shell = group(g)
  plinth(g)
  side(shell, 1)
  side(shell, -1)
  frontSides(shell)
  batch(shell)
  contact(g, 3180, 2420, 0, 4, -30, 0.34, 0.61)
  contact(g, 2590, 1630, 0, 5, 80, 0.65, 0.38)
  contact(g, 1490, 1100, 0, 5, -680, 0.38, 0.36)
  const left = makeDoor(g, -1),
    right = makeDoor(g, 1)
  const update = machinePanel(g)
  return {
    group: g,
    update(s: MachineState) {
      const t = s.door * s.door * (3 - 2 * s.door)
      left.position.x = -466 * t
      right.position.x = 466 * t
      if (g.visible) update(s)
    },
  }
}
