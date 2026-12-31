import { defineConfig } from 'vite'
import { statSync } from 'node:fs'
import { boxIcons } from './scripts/boxIcons.mjs'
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
    __VISION_SIZES__: JSON.stringify({
      model: statSync('public/model/hand_landmarker.task').size,
      simd: statSync('public/wasm/vision_wasm_internal.wasm').size,
      portable: statSync('public/wasm/vision_wasm_nosimd_internal.wasm').size,
    }),
  },
  build: { copyPublicDir: false },
  plugins: [
    boxIcons(),
    {
      name: 'efir-pages-headers',
      apply: 'build',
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
