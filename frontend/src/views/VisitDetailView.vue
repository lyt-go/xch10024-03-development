<template>
  <section class="page visit-detail-page" data-module="visit-detail">
    <header class="page-head">
      <div>
        <h2>到访详情</h2>
        <p class="page-desc">
          从实际配对的到访打开详情：查看这条到访为哪条观察作证、属于哪一笔复核，并提交该观察的补记。
        </p>
      </div>
      <div class="page-actions">
        <a class="btn" href="/pending-review">返回待复核</a>
      </div>
    </header>
    <VisitDetailPanel :initial-visit-id="visitParam" />
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import VisitDetailPanel from '@/components/VisitDetailPanel.vue'

const route = useRoute()
const visitParam = computed(() => {
  const query = route.query.visit
  return typeof query === 'string' ? query : ''
})
</script>
