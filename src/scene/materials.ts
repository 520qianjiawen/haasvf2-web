import type { Blank } from '../cnc/machine'

// Visual appearance only. Changing alloy does not change the programmed feed or cutter geometry.
export const finishes = {
  aluminum: { top: 0xaeb8c3, side: 0xbdc6d1, chip: 0xe1ebf5, metalness: 0.56, roughness: 0.46 },
  steel: { top: 0x727e8b, side: 0x8994a2, chip: 0xabb8c9, metalness: 0.77, roughness: 0.35 },
  brass: { top: 0xd8ab61, side: 0xe1b25d, chip: 0xffdb88, metalness: 0.71, roughness: 0.36 },
} satisfies Record<Blank['material'], Record<string, number>>
