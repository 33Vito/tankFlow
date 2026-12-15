import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { build } from 'vite'

// Use Vite's inline blob workers only for the portable build.
const { output } = await build({
  resolve: { alias: [{ find: /(.+\.worker\.ts)\?worker$/, replacement: '$1?worker&inline' }] },
  build: { write: false, copyPublicDir: false, modulePreload: false },
})
const html = output.find((file) => file.fileName === 'index.html')
const js = output.find((file) => file.isEntry)
const css = output.find((file) => file.fileName.endsWith('.css'))
if (!html || !js || !css || output.length !== 3) throw Error('Expected one page, script and stylesheet')

async function dataUrl(path, mime) {
  return 'data:' + mime + ';base64,' + (await readFile('public/' + path, 'base64'))
}
let styles = css.source
for (const font of ['inter', 'space-grotesk']) {
  const path = 'fonts/' + font + '.woff2'
  styles = styles.replace('../' + path, await dataUrl(path, 'font/woff2'))
  styles += '\n/*! ' + (await readFile('public/fonts/' + font + '-LICENSE.txt', 'utf8')) + ' */'
}
const page = html.source
  .replace('./tank.svg', await dataUrl('tank.svg', 'image/svg+xml'))
  .replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + styles + '</style>')
  .replace(/<script type="module"[^>]*><\/script>/, () =>
    '<script type="module">' + js.code.replaceAll(/<\/script/gi, '<\\/script') + '</script>')
if (/\b(?:src|href)="\.\/assets\/|url\(\.\.\//.test(page)) throw Error('Unbundled assets')
await mkdir('dist-single', { recursive: true })
await writeFile('dist-single/index.html', page)
console.log('Wrote dist-single/index.html')
