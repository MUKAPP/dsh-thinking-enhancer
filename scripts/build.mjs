import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
const root = new URL('../', import.meta.url)
await mkdir(new URL('lib/', root), { recursive: true })
for (const file of ['index.js', 'core.js', 'reasoning.js', 'translation.js']) {
  await copyFile(new URL('src/' + file, root), new URL('lib/' + file, root))
}
const shared = (await readFile(new URL('src/reasoning.js', root), 'utf8')).replace(/^export /gm, '')
const client = await readFile(new URL('src/client.js', root), 'utf8')
await writeFile(new URL('lib/client.js', root), 'window.__ModuleLoader__.load({ id: "dsh-thinking-enhancer", factory: (require) => {\nconst module = { exports: {} }; const exports = module.exports;\n' + shared + '\n' + client + '\nreturn module.exports;\n} });\n')
console.log('已构建 Host 和 Web Client')
