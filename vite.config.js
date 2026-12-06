import { defineConfig } from 'vite';

export default defineConfig({
  // Rutas relativas para que el build funcione tanto en local como desplegado
  // en GitHub Pages bajo /GRAFICACION/.
  base: './',
  optimizeDeps: {
    exclude: ['@babylonjs/havok']
  }
});
