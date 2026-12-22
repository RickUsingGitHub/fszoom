import { defineConfig } from 'vite';
import { atcNeuralTtsPlugin } from './viteAtcTtsPlugin';

export default defineConfig({
  plugins: [atcNeuralTtsPlugin()],
  server: {
    host: true,
    port: 5174
  },
  build: {
    target: 'es2022'
  }
});
