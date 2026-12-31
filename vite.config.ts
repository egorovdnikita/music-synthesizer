import { defineConfig } from 'vite'
const headers = {
  'Permissions-Policy': 'camera=(self), microphone=()',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
}
export default defineConfig({
  server: { headers: { 'Permissions-Policy': headers['Permissions-Policy'] } },
  preview: { headers },
})
