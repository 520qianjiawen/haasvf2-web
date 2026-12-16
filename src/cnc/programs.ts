export interface NCProgram {
  name: string
  text: string
}
export function programTitle(source: string) {
  return source.match(/^\s*O\d+\s*\(([^)]*)\)/im)?.[1]
}
export const samples: NCProgram[] = Object.entries(
  import.meta.glob<string>('../../examples/*.nc', { query: '?raw', import: 'default', eager: true }),
).map(([path, text]) => ({ name: path.split('/').pop()!, text: text.trim() }))
