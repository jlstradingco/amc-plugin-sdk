<script setup lang="ts">
import { computed } from 'vue'
import { inlineSegments } from '../../api-facts'

const props = defineProps<{ text: string }>()
const segments = computed(() => inlineSegments(props.text))
</script>

<template>
  <span class="api-inline"><template v-for="(segment, index) in segments" :key="index"><code v-if="segment.code">{{ segment.text }}</code><template v-else>{{ segment.text }}</template></template></span>
</template>
