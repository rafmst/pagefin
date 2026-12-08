import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'

const destination = new URL('../public/pdf/', import.meta.url)
await mkdir(destination, { recursive: true })
for (const name of ['cmaps', 'standard_fonts', 'wasm', 'LICENSE']) {
  await cp(new URL('../node_modules/pdfjs-dist/' + name, import.meta.url), new URL(name, destination), { recursive: true })
}

const fontDirectory = new URL('../public/reader-fonts/', import.meta.url)
await mkdir(fontDirectory, { recursive: true })
const variableFonts = [
  'atkinson-hyperlegible-next', 'crimson-pro', 'inter', 'libre-baskerville', 'literata',
  'lora', 'merriweather', 'newsreader', 'source-serif-4',
]
const packages = [
  ...variableFonts.map(name => ({ name, scope: '@fontsource-variable', styles: ['index.css', 'wght-italic.css'] })),
  { name: 'ibm-plex-mono', scope: '@fontsource', styles: ['400.css', '400-italic.css', '700.css', '700-italic.css'] },
]
const rules = []
for (const { name, scope, styles } of packages) {
  const source = new URL(`../node_modules/${scope}/${name}/`, import.meta.url)
  const target = new URL(name + '/', fontDirectory)
  await mkdir(new URL('files/', target), { recursive: true })
  await cp(new URL('LICENSE', source), new URL('LICENSE', target))
  const files = new Set()
  for (const style of styles) {
    const css = await readFile(new URL(style, source), 'utf8')
    for (const [, file] of css.matchAll(/url\(\.\/(files\/[^)]+)\)/g)) files.add(file)
    rules.push(css.replaceAll('url(./files/', `url(./${name}/files/`))
  }
  await Promise.all([...files].map(file => cp(new URL(file, source), new URL(file, target))))
}
await writeFile(new URL('fonts.css', fontDirectory), rules.join('\n'))
