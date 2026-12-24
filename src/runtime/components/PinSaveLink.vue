<script setup lang="ts">
import { computed } from 'vue'
import { pinSaveUrl } from '../core/pinterest'

/** A plain link to Pinterest's Save page. It loads no script and sets no cookie. */
const props = defineProps<{
  /** Full address of the page to save. Add UTM tags here if you want them. */
  url: string
  /** Full address of the Pin image. */
  media: string
  description: string
}>()
const href = computed(() => pinSaveUrl({ url: props.url, media: props.media, description: props.description }))
</script>

<template>
  <a :href="href" target="_blank" rel="noopener nofollow"><slot>Save to Pinterest</slot></a>
</template>
