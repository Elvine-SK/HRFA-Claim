<script setup lang="ts">
// Flag of a country by its ISO 3166-1 alpha-2 code, from the Flagpack icon set (@iconify-json/flagpack, MIT).
// The icon set is served by the app itself, so flags show without internet access. Styled like Flagpack's own
// component: rounded corners, a light-to-dark "real-linear" gradient, a soft border and a drop shadow.
const props = withDefaults(defineProps<{ code: string | null | undefined; size?: 's' | 'm' | 'l' }>(), {
  size: 'm',
})
const name = computed(() => (props.code && /^[A-Za-z]{2}$/.test(props.code) ? flagIcon(props.code) : null))
</script>

<template>
  <span v-if="name" class="country-flag" :class="`country-flag--${size}`" aria-hidden="true">
    <UIcon :name="name" class="country-flag__icon" />
  </span>
</template>

<style scoped>
/* Flagpack sizes: S 16x12, M 20x15, L 32x24. */
.country-flag {
  position: relative;
  display: inline-block;
  flex-shrink: 0;
  overflow: hidden;
  vertical-align: middle;
  border-radius: 2px;
  box-shadow:
    0 1px 2px rgb(0 0 0 / 0.12),
    0 2px 4px rgb(0 0 0 / 0.08);
}
.country-flag--s {
  width: 16px;
  height: 12px;
}
.country-flag--m {
  width: 20px;
  height: 15px;
}
.country-flag--l {
  width: 32px;
  height: 24px;
  border-radius: 4px;
  box-shadow:
    0 2px 3px rgb(0 0 0 / 0.14),
    0 4px 8px rgb(0 0 0 / 0.1);
}
.country-flag__icon {
  display: block;
  width: 100%;
  height: 100%;
}
/* The "bumper" look: light top-left, darker bottom-right, blended over the colours, and a soft inner border. */
.country-flag::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: linear-gradient(149deg, rgb(255 255 255 / 0.7) 0%, rgb(255 255 255 / 0) 45%, rgb(0 0 0 / 0.45) 100%);
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.35);
  mix-blend-mode: overlay;
  pointer-events: none;
}
</style>
