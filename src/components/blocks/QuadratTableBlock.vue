<template>
  <DataTableGrid :block-attrs="blockAttrs" :readonly="readonly" :block-id="blockId" :controller="controller" kind="quadrat" />
</template>

<script setup>
import DataTableGrid from './DataTableGrid.vue'

defineProps({
  blockAttrs: { type: Object, required: true },
  readonly: { type: Boolean, default: false },
  blockId: { type: String, required: true },
  controller: { type: Object, required: true },
})
</script>
