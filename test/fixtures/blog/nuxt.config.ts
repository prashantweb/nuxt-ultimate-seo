import ultimateSeo from '../../../src/module'

export default defineNuxtConfig({
  modules: [ultimateSeo, '@nuxt/content'],
  compatibilityDate: '2026-12-01',
  telemetry: false,
  content: { experimental: { nativeSqlite: true } },
  nitro: { storage: { logs: { driver: 'memory' } } },
  runtimeConfig: { ultimateSeo: { token: 'test-token' } },
  ultimateSeo: {
    trailingSlash: 'strip',
    redirects: {
      csv: 'redirects.csv',
      allowedHosts: ['example.org'],
      rules: [
        { from: '/old', to: '/about' },
        { from: '/blog/**', to: '/articles/**' },
        { from: '/gone', status: 410 },
        { from: '/(\\d{4})/(.+)', to: '/articles/$2', match: 'regex' },
        { from: '/form', to: '/api/echo', status: 308 },
        { from: '/partner', to: 'https://example.org/x' },
      ],
    },
    notFound: { storage: 'logs', flushSeconds: 0 },
  },
})
