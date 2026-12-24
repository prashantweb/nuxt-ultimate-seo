import { defineBuildConfig } from 'unbuild'

export default defineBuildConfig({
  entries: [{ input: 'src/cli/index', name: 'cli' }],
  externals: ['h3', 'nitropack', 'nitropack/runtime', 'pathe', 'citty', 'htmlparser2', 'turndown'],
  rollup: { emitCJS: false },
})
