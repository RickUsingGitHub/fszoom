import { defineConfig, Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { atcNeuralTtsPlugin } from './viteAtcTtsPlugin';

function vrDebugLoggerPlugin(): Plugin {
  return {
    name: 'vr-debug-logger',
    configureServer(server) {
      server.middlewares.use('/api/vr-log', (req, res) => {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          console.log('[QUEST-VR-LOG]', body);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end('{"ok":true}');
        });
      });
    }
  };
}

export default defineConfig({
  base: './',
  plugins: [basicSsl(), vrDebugLoggerPlugin(), atcNeuralTtsPlugin()],
  server: {
    host: true,
    port: 5173,
    https: {}
  },
  build: {
    target: 'es2022'
  }
});
