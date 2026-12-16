import { readFile, writeFile } from 'node:fs/promises'
const paths = [
  'three',
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource-variable/roboto-condensed',
]
const notices = await Promise.all(
  paths.map(async (name) => {
    const root = 'node_modules/' + name + '/'
    const { version } = JSON.parse(await readFile(root + 'package.json', 'utf8'))
    return [name + ' ' + version, await readFile(root + 'LICENSE', 'utf8')].join('\n\n')
  }),
)
await writeFile(
  'public/third-party.txt',
  notices.join('\n\n------------------------------------------------------------\n\n'),
)
