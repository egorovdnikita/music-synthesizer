import { defineConfig } from 'vite'
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { boxIcons } from './scripts/boxIcons.mjs'
const start = readFileSync('public/model/start.bin')
const revision = createHash('sha256').update(start).digest('hex').slice(0, 12)
const headers = {
  'Permissions-Policy': 'camera=(self), microphone=()',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; connect-src 'self' blob:; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src 'none'; form-action 'none'",
}
export default defineConfig({
  define: {
    __START_MODEL__: JSON.stringify({ url: '/model/start.bin?v=' + revision, size: start.length }),
    __VISION_SIZES__: JSON.stringify({
      model: statSync('public/model/hand_landmarker.task').size,
      simd: statSync('public/wasm/vision_wasm_internal.wasm').size,
      portable: statSync('public/wasm/vision_wasm_nosimd_internal.wasm').size,
    }),
  },
  build: {
    copyPublicDir: false,
    rolldownOptions: { input: { index: 'index.html', preload: 'src/preload.ts' } },
  },
  plugins: [
    boxIcons(),
    {
      name: 'efir-pages-headers',
      apply: 'build',
      transformIndexHtml(_, { bundle }) {
        const entry = Object.values(bundle ?? {}).find(
          (chunk) => chunk.type === 'chunk' && chunk.name === 'preload',
        )
        if (!entry) throw new Error('Нет модуля фоновой загрузки')
        return [
          {
            tag: 'script',
            attrs: { type: 'module', async: true, src: '/' + entry.fileName },
            injectTo: 'head-prepend',
          },
        ]
      },
      generateBundle() {
        const rules = Object.entries(headers).map(([key, value]) => '  ' + key + ': ' + value)
        this.emitFile({
          type: 'asset',
          fileName: '_headers',
          source: [
            '/*',
            ...rules,
            '/assets/*',
            '  Cache-Control: public, max-age=31536000, immutable',
            '/wasm/*.js',
            '  Cache-Control: public, max-age=86400',
            '',
          ].join('\n'),
        })
      },
    },
  ],
  server: { headers: { 'Permissions-Policy': headers['Permissions-Policy'] } },
  preview: { headers },
})
