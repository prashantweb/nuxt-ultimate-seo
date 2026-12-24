<script setup lang="ts">
const route = useRoute()
const { data } = await useAsyncData(route.path, () => queryCollection('articles').path(route.path).first())
if (!data.value)
  throw createError({ statusCode: 404, statusMessage: 'Not Found', fatal: true })
useHead({ title: data.value.title })
</script>

<template><main><ContentRenderer v-if="data" :value="data" /></main></template>
