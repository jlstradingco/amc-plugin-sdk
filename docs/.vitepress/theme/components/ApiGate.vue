<script setup lang="ts">
import { computed } from 'vue'
import { methodFacts, namespaceFacts } from '../../api-facts'
import ApiInline from './ApiInline.vue'

const props = defineProps<{ namespace: string; method?: string }>()
const lines = computed(() => {
  if (props.method !== undefined) {
    const facts = methodFacts(props.namespace, props.method)
    return facts === undefined ? undefined : { availability: facts.availabilityDetail, permission: facts.permissionDetail }
  }
  const facts = namespaceFacts(props.namespace)
  return facts === undefined ? undefined : { availability: facts.availabilityDetail, permission: facts.permissionDetail }
})
</script>

<template>
  <p v-if="lines" class="api-gate">
    <strong>Availability:</strong> <ApiInline :text="lines.availability" /><br />
    <strong>Required Permission:</strong> <ApiInline :text="lines.permission" />
  </p>
</template>
