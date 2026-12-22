<script setup lang="ts">
import { computed } from 'vue'
import { namespaceFacts } from '../../api-facts'
import { API_PAGES } from '../../api-pages'
import ApiInline from './ApiInline.vue'

const rows = computed(() =>
  API_PAGES.map((page) => {
    if (page.namespace === undefined) {
      return {
        title: page.title,
        link: page.link,
        description: page.description,
        availability: page.fixed?.availability ?? '',
        permission: page.fixed?.permission ?? ''
      }
    }
    const facts = namespaceFacts(page.namespace)
    return {
      title: page.title,
      link: page.link,
      description: page.description,
      availability: facts?.availability ?? 'Unknown namespace',
      permission: facts?.permissionSummary ?? 'Unknown namespace'
    }
  })
)
</script>

<template>
  <table>
    <thead>
      <tr>
        <th>API</th>
        <th>Description</th>
        <th>Availability</th>
        <th>Permission</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="row in rows" :key="row.link">
        <td><a :href="row.link">{{ row.title }}</a></td>
        <td>{{ row.description }}</td>
        <td>{{ row.availability }}</td>
        <td><ApiInline :text="row.permission" /></td>
      </tr>
    </tbody>
  </table>
</template>
