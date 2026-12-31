import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { build } from 'vite'
import { boxIcons } from '../scripts/boxIcons.mjs'

// Сверяем список с обеими ветками JSX, включая экраны, закрытые при старте.
function referencedIcons() {
  const refs = new Set<string>()
  const src = fileURLToPath(new URL('../src', import.meta.url))
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => join(src, file))
  files.push(fileURLToPath(new URL('./components.tsx', import.meta.resolve('@box-ui/react'))))

  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true)
    function visit(node: ts.Node) {
      if (ts.isVariableDeclaration(node) && node.type?.getText().includes('IconName')) {
        const list = node.name.getText()
        assert.ok(list === 'actions' || list === 'gestures', 'Новый набор иконок ' + list)
        assert.ok(node.initializer && ts.isArrayLiteralExpression(node.initializer))
        for (const row of node.initializer.elements) {
          assert.ok(ts.isArrayLiteralExpression(row))
          const name = row.elements[list === 'actions' ? 1 : 0]
          assert.ok(ts.isStringLiteral(name))
          const style = list === 'gestures' && name.text !== 'volume-cross' ? 'linear' : 'bold'
          refs.add(style + '/' + name.text)
        }
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText()
        const attr = (key: string) =>
          node.attributes.properties.filter(ts.isJsxAttribute).find((a) => a.name.getText() === key)
        if (tag === 'BoxUIProvider') {
          const variant = attr('iconStyle')?.initializer
          assert.ok(variant && ts.isStringLiteral(variant) && variant.text === 'bold')
        }
        if (tag === 'Action' || tag === 'Icon') {
          const prop = attr('name')?.initializer
          assert.ok(prop)
          const value = ts.isJsxExpression(prop) ? prop.expression : prop
          assert.ok(value)
          // Action передаёт name в Icon, панели берут имена из массивов выше.
          if (ts.isIdentifier(value)) {
            assert.ok(
              (file.endsWith('controls.tsx') && tag === 'Icon' && value.text === 'name') ||
                (file.endsWith('panels.tsx') && value.text === (tag === 'Icon' ? 'icon' : 'name')),
              'Новая динамическая иконка ' + node.getText(),
            )
          } else {
            const variant = attr('iconStyle')?.initializer
            assert.ok(!variant || ts.isStringLiteral(variant), node.getText())
            const style = variant?.text ?? (attr('linear') ? 'linear' : 'bold')
            const names = ts.isConditionalExpression(value) ? [value.whenTrue, value.whenFalse] : [value]
            for (const name of names) {
              assert.ok(ts.isStringLiteral(name), 'Новый способ выбора иконки ' + node.getText())
              refs.add(style + '/' + name.text)
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return refs
}

test('Box UI — в сборке только используемые пары имени и стиля, исходные SVG без отдельных чанков', async () => {
  const entry = fileURLToPath(new URL('./data/styles.ts', import.meta.resolve('@box-ui/icons')))
  const result = await build({
    configFile: false,
    publicDir: false,
    logLevel: 'silent',
    plugins: [boxIcons()],
    build: { write: false, outDir: join(tmpdir(), 'efir-icons-test'), lib: { entry, formats: ['es'] } },
  })
  const { output } = Array.isArray(result) ? result[0] : result
  assert.equal(output.length, 1)
  const [chunk] = output
  assert.equal(chunk.type, 'chunk')
  assert.deepEqual(chunk.dynamicImports, [])
  const { styleParts } = await import(
    'data:text/javascript;base64,' + Buffer.from(chunk.code).toString('base64')
  )
  const found = new Set<string>()
  for (const style of Object.keys(styleParts)) {
    const dir = join(dirname(entry), style)
    const original = Object.assign(
      {},
      ...readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .map((file) => JSON.parse(readFileSync(join(dir, file), 'utf8'))),
    )
    for (const load of styleParts[style]) {
      for (const [name, svg] of Object.entries(await load())) {
        const key = style + '/' + name
        assert.equal(svg, original[name], key)
        found.add(key)
      }
    }
  }
  assert.deepEqual(found, referencedIcons())
})
