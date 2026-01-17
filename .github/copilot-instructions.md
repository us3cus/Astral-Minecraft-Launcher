# Copilot Instructions for nasral-launcher-electron

This project is a Vue 3 application built with TypeScript and Vite. It is currently a frontend-only setup but may evolve into an Electron application (given the project name).

## Project Context & Architecture

-   **Framework**: Vue 3 (Composition API)
-   **Build Tool**: Vite
-   **Language**: TypeScript (Strict mode enabled)
-   **State Management**: Composition API `ref`/`reactive` (No external store like Pinia yet).
-   **Router**: None currently installed.

### Directory Structure
-   `src/`: Source code root.
    -   `main.ts`: Application entry point.
    -   `App.vue`: Root component.
    -   `components/`: Reusable UI components.
    -   `assets/`: Static assets (images, fonts).
-   `public/`: Static files served as-is.

## Coding Standards & Patterns

### Vue Components
-   **Syntax**: ALWAYS use `<script setup lang="ts">`.
-   **Styling**: Use `<style scoped>` for component-specific styles.
-   **Props/Emits**: Use `defineProps<{ ... }>()` and `defineEmits<{ ... }>()` with generic type arguments for better type inference.
-   **Naming**:
    -   Component files: `PascalCase.vue` (e.g., `HelloWorld.vue`).
    -   Component tags in templates: `<PascalCase />`.
-   **Reactivity**: Prefer `ref` for primitives and `reactive` for objects, but be consistent.

### TypeScript
-   **Strict Mode**: The project runs in strict TS mode. Avoid `any`. Define interfaces/types for all data structures.
-   **No Implicit Any**: Explicitly type function parameters and return values if inference is insufficient.
-   **Type Definitions**: prefer putting shared types in a `types/` directory or collocated if specific to a component.

### Example Component Pattern
```vue
<script setup lang="ts">
import { ref } from 'vue'

interface Props {
  initialCount?: number
}

const props = withDefaults(defineProps<Props>(), {
  initialCount: 0
})

const count = ref(props.initialCount)

function increment() {
  count.value++
}
</script>

<template>
  <button @click="increment">{{ count }}</button>
</template>

<style scoped>
button {
  font-weight: bold;
}
</style>
```

## Development Workflow

-   **Start Dev Server**: `npm run dev`
    -   Runs Vite dev server, usually at `http://localhost:5173`.
-   **Build for Production**: `npm run build`
    -   Uses `vue-tsc` for type checking followed by `vite build`.
-   **Type Check**: `npm run build` runs type checking, or run `npx vue-tsc --noEmit` locally.

## Important Dependencies
-   `vue`: Core framework.
-   `vite`: Build tool.
-   `typescript`: Language support.
