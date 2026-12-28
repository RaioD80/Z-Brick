import { defineConfig } from 'vite';

// Caminhos relativos: o site funciona em usuario.github.io/<repositorio>/.
export default defineConfig({
  base: './',
  build: {
    chunkSizeWarningLimit: 1000,
    // Partes opcionais da jsPDF, para converter HTML e SVG. O manual não usa.
    rolldownOptions: { external: ['canvg', 'dompurify', 'html2canvas'] },
  },
});
