import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const sample = (name: string) => readFileSync(new URL('./public/samples/' + name + '-export.csv', import.meta.url), 'utf8')

export default defineConfig({
  base: './',
  define: { __SAMPLES__: JSON.stringify({ L: sample('erp'), R: sample('app') }) }
})
