import { defineConfig } from 'vite';

// Caminhos relativos: o site funciona em usuario.github.io/<repositorio>/.
export default defineConfig({
  base: './',
  build: { chunkSizeWarningLimit: 1000 },
});
