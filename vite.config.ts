import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const sample = (name: string) => readFileSync(new URL('./public/samples/' + name + '-export.csv', import.meta.url), 'utf8')

export default defineConfig({
  base: './',
  build: { modulePreload: false },
  esbuild: { drop: ['console'] },
  plugins: [{
    name: 'local-only',
    apply: 'build',
    transformIndexHtml: () => [{
      tag: 'meta',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content: "default-src 'none'; connect-src 'none'; script-src 'self'; style-src 'self'; " +
          "img-src data:; worker-src blob:; base-uri 'none'; form-action 'none'"
      },
      injectTo: 'head-prepend'
    }]
  }],
  define: { __SAMPLES__: JSON.stringify({ L: sample('erp'), R: sample('app') }) }
})
