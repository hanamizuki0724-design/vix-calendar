import { defineConfig } from 'vite'
const repo = process.env.GITHUB_REPOSITORY?.split('/').at(-1)
export default defineConfig({
  base: process.env.PAGES_BASE ?? (repo && !repo.endsWith('.github.io') ? '/' + repo + '/' : '/'),
})
