import { defineConfig } from 'vite'
const headers = {
  'Permissions-Policy': 'camera=(self), microphone=()',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; frame-src 'none'; form-action 'none'",
}
export default defineConfig({
  build: { copyPublicDir: false },
  plugins: [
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
            '/wasm/*',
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
