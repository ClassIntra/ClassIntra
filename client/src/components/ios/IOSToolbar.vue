<template>
  <div class="ios-toolbar">
    <slot></slot>
  </div>
</template>

<script>
export default {
  name: 'IOSToolbar'
};
</script>

<style scoped>
.ios-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--spacing-sm);
  padding: var(--spacing-sm) var(--spacing-md);
  margin: 8px 12px 12px;
  border-radius: var(--ci-radius-panel);
  background: var(--ci-glass-fill);
  backdrop-filter: blur(var(--ci-glass-blur));
  -webkit-backdrop-filter: blur(var(--ci-glass-blur));
  border: 1px solid var(--ci-glass-border);
  box-shadow: var(--ci-glass-shadow);
  min-height: 56px;
}
</style>
