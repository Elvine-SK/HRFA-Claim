<script setup lang="ts">
import type { ResolvedBrand } from '@elvine-sk/platform-nuxt/utils'

// The sidebar header and the sign-in panel as they will look once saved.
defineProps<{ brand: ResolvedBrand }>()
const { t } = useI18n()
</script>

<template>
  <div class="bp" data-testid="brand-preview">
    <div class="bp-cap">{{ t('admin.brand.previewSidebar') }}</div>
    <div class="bp-side">
      <PlatformBrandMark :brand="brand" />
      <span class="bp-name">
        <b>{{ brand.name }}</b>
        <small v-if="brand.slogan">{{ brand.slogan }}</small>
      </span>
      <span class="bp-rail"><PlatformBrandMark :brand="brand" variant="mark" :size="30" /></span>
    </div>
    <div class="bp-cap">{{ t('admin.brand.previewSignIn') }}</div>
    <div class="bp-signin">
      <b>{{ brand.signIn.title }}</b>
      <p>{{ brand.signIn.text }}</p>
      <ul>
        <li v-for="(f, i) in brand.signIn.features" :key="i">{{ f }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.bp {
  display: grid;
  gap: 8px;
}
.bp-cap {
  margin-top: 4px;
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.05em;
  text-transform: uppercase;
}
.bp-side {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-r-md);
  background: var(--app-surface-2);
}
.bp-name {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
}
.bp-name b {
  overflow: hidden;
  font-size: 15px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bp-name small {
  overflow: hidden;
  color: var(--app-muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bp-rail {
  display: grid;
  padding: 6px;
  border-inline-start: 1px solid var(--app-border);
  place-items: center;
}
.bp-signin {
  padding: 16px;
  border-radius: var(--app-r-md);
  background: var(--app-grad);
  color: var(--app-grad-fg);
}
.bp-signin b {
  font-size: 17px;
}
.bp-signin p {
  margin: 6px 0 8px;
  font-size: 12.5px;
  opacity: 0.9;
}
.bp-signin ul {
  margin: 0;
  padding-inline-start: 18px;
  font-size: 12px;
}
</style>
