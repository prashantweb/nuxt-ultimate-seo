import { defineCollection, defineContentConfig, z } from '@nuxt/content'

export default defineContentConfig({
  collections: { articles: defineCollection({ type: 'page', source: '**/*.md', schema: z.object({ seoId: z.string().optional(), draft: z.boolean().optional() }) }) },
})
