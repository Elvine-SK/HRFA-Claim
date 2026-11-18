<script setup lang="ts">
import type { BrandText } from '@elvine-sk/platform-core'

// One brand text in English and Lao; an empty box shows (and keeps) the shipped value.
const props = defineProps<{ field: string; label: string; shipped: string; long?: boolean }>()
const model = defineModel<BrandText | undefined>()
const { t } = useI18n()

function set(lang: 'en' | 'lo', value: string) {
  const next = { ...model.value, [lang]: value }
  if (!next.en) delete next.en
  if (!next.lo) delete next.lo
  model.value = Object.keys(next).length ? next : undefined
}
</script>

<template>
  <div class="btf">
    <div class="btf-head">
      <span class="btf-label">{{ label }}</span>
      <UButton
        v-if="model"
        size="sm"
        color="neutral"
        variant="ghost"
        icon="i-lucide-rotate-ccw"
        :data-testid="`brand-reset-${props.field}`"
        @click="model = undefined"
      >
        {{ t('admin.brand.reset') }}
      </UButton>
    </div>
    <div v-for="lang in ['en', 'lo'] as const" :key="lang" class="btf-row">
      <span class="btf-lang mono">{{ lang.toUpperCase() }}</span>
      <UTextarea
        v-if="long"
        :model-value="model?.[lang] ?? ''"
        :placeholder="shipped"
        :rows="2"
        autoresize
        :aria-label="`${label} (${lang.toUpperCase()})`"
        :data-testid="`brand-text-${props.field}-${lang}`"
        class="w-full"
        @update:model-value="(v: string) => set(lang, v)"
      />
      <UInput
        v-else
        :model-value="model?.[lang] ?? ''"
        :placeholder="shipped"
        :aria-label="`${label} (${lang.toUpperCase()})`"
        :data-testid="`brand-text-${props.field}-${lang}`"
        class="w-full"
        @update:model-value="(v: string) => set(lang, v)"
      />
    </div>
  </div>
</template>

<style scoped>
.btf {
  display: grid;
  gap: 6px;
}
.btf-head {
  display: flex;
  min-height: 30px;
  align-items: center;
  justify-content: space-between;
}
.btf-label {
  font-size: 13px;
  font-weight: 600;
}
.btf-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.btf-lang {
  width: 22px;
  padding-top: 11px;
  color: var(--app-muted);
  font-size: 11px;
}
</style>
