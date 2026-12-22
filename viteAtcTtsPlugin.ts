import type { Plugin } from 'vite';

const ALLOWED_VOICES = new Set([
  'en-AU-WilliamMultilingualNeural',
  'en-AU-NatashaNeural',
  'en-NZ-MitchellNeural',
  'en-NZ-MollyNeural',
  'en-GB-OliverNeural',
  'en-GB-HollieNeural',
  'en-US-AndrewNeural',
  'en-US-BrianNeural',
  'en-US-AvaNeural',
  'en-US-EmmaNeural',
  'en-US-GuyNeural',
  'en-US-AriaNeural',
  'en-US-ChristopherNeural',
  'en-US-SteffanNeural'
]);

const audioCache = new Map<string, Buffer>();
const MAX_CACHE = 120;

export function atcNeuralTtsPlugin(): Plugin {
  return {
    name: 'skyquest-atc-neural-tts',
    configureServer(server) {
      server.middlewares.use('/api/atc-tts', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }

        let raw = '';
        req.on('data', (chunk) => {
          raw += chunk;
          if (raw.length > 4096) req.destroy();
        });

        req.on('end', async () => {
          try {
            const parsed = JSON.parse(raw || '{}') as {
              text?: string;
              voice?: string;
              rate?: string;
            };
            const text = String(parsed.text || '').trim().slice(0, 280);
            const voice = ALLOWED_VOICES.has(String(parsed.voice))
              ? String(parsed.voice)
              : 'en-AU-WilliamMultilingualNeural';
            const rate = /^[-+]\d{1,2}%$/.test(String(parsed.rate || ''))
              ? String(parsed.rate)
              : '+6%';

            if (!text) {
              res.statusCode = 400;
              res.end('Missing text');
              return;
            }

            const cacheKey = `${voice}|${rate}|${text}`;
            const cached = audioCache.get(cacheKey);
            if (cached) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'audio/mpeg');
              res.setHeader('Cache-Control', 'no-store');
              res.end(cached);
              return;
            }

            const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts');
            const tts = new MsEdgeTTS();
            await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
            const { audioStream } = tts.toStream(text, { rate });
            const chunks: Buffer[] = [];
            for await (const c of audioStream) {
              chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
            }
            const audioBuf = Buffer.concat(chunks);
            if (audioBuf.length < 200) {
              throw new Error('Empty neural TTS buffer');
            }

            if (audioCache.size >= MAX_CACHE) {
              const oldest = audioCache.keys().next().value;
              if (oldest) audioCache.delete(oldest);
            }
            audioCache.set(cacheKey, audioBuf);

            res.statusCode = 200;
            res.setHeader('Content-Type', 'audio/mpeg');
            res.setHeader('Cache-Control', 'no-store');
            res.end(audioBuf);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn('[ATC-TTS] fallback needed:', msg);
            res.statusCode = 503;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: msg }));
          }
        });
      });
    }
  };
}
