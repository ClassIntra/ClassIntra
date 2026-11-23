<template>
  <div class="ios-card" :class="{ 'ios-card-inset': inset }">
    <slot></slot>
  </div>
</template>

<script>
export default {
  name: 'IOSCard',
  props: {
    inset: {
      type: Boolean,
      default: false
    }
  }
};
</script>

<style scoped>
.ios-card {
  background: var(--card-bg);
  border-radius: var(--ci-radius-group, 20px);
  overflow: hidden;
}

.ios-card-inset {
  margin: 0 var(--spacing-md);
  border-radius: var(--ci-radius-group, 20px);
  box-shadow: var(--ci-content-shadow, var(--shadow-sm));
}
</style>
