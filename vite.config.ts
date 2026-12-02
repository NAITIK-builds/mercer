import { defineConfig, Plugin, ViteDevServer, PreviewServer } from 'vite';
import react from '@vitejs/plugin-react';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { IncomingMessage, ServerResponse } from 'http';

const ALLOWED_VOICES = new Set([
  'en-IN-NeerjaNeural',
  'en-IN-PrabhatNeural',
  'en-US-AriaNeural',
  'en-GB-SoniaNeural',
]);

const audioCache = new Map<string, Buffer>();

async function synthesizeToBuffer(
  text: string,
  voice: string,
  ratePercent: string
): Promise<Buffer> {
  const safeVoice = ALLOWED_VOICES.has(voice) ? voice : 'en-IN-NeerjaNeural';
  const cacheKey = `${safeVoice}::${ratePercent}::${text}`;
  const cached = audioCache.get(cacheKey);
  if (cached) return cached;

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 10000,
    synthesisTimeoutMs: 30000,
  });

  await tts.setMetadata(safeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

  return await new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const { audioStream } = tts.toStream(text, { rate: ratePercent });

    audioStream.on('data', (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });

    audioStream.on('end', () => {
      tts.close();
      const buffer = Buffer.concat(chunks);
      if (buffer.length > 0) {
        if (audioCache.size > 200) {
          const oldest = audioCache.keys().next().value;
          if (oldest) audioCache.delete(oldest);
        }
        audioCache.set(cacheKey, buffer);
      }
      resolve(buffer);
    });

    audioStream.on('error', (err: Error) => {
      tts.close();
      reject(err);
    });
  });
}

function attachTtsMiddleware(server: ViteDevServer | PreviewServer) {
  server.middlewares.use(
    '/api/tts',
    (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      if (req.method !== 'POST') {
        next();
        return;
      }

      let rawBody = '';
      req.on('data', (chunk) => {
        rawBody += chunk.toString();
        if (rawBody.length > 16384) {
          res.statusCode = 413;
          res.end('Payload too large');
        }
      });

      req.on('end', async () => {
        try {
          const parsed = JSON.parse(rawBody || '{}') as {
            text?: string;
            voice?: string;
            rate?: number;
          };
          const text = (parsed.text || '').trim();
          if (!text) {
            res.statusCode = 400;
            res.end(JSON.stringify({ error: 'Missing text' }));
            return;
          }

          const voice = parsed.voice || 'en-IN-NeerjaNeural';
          const rateMultiplier = typeof parsed.rate === 'number' ? parsed.rate : 0.96;
          const pct = Math.round((rateMultiplier - 1) * 100);
          const ratePercent = `${pct >= 0 ? '+' : ''}${pct}%`;

          const audioBuffer = await synthesizeToBuffer(text, voice, ratePercent);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'audio/mpeg');
          res.setHeader('Content-Length', String(audioBuffer.length));
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.end(audioBuffer);
        } catch (err) {
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              error: 'Neural TTS synthesis unavailable',
              detail: err instanceof Error ? err.message : String(err),
            })
          );
        }
      });
    }
  );
}

function neuralTtsPlugin(): Plugin {
  return {
    name: 'mercer-neural-tts',
    configureServer(server) {
      attachTtsMiddleware(server);
    },
    configurePreviewServer(server) {
      attachTtsMiddleware(server);
    },
  };
}

export default defineConfig({
  plugins: [react(), neuralTtsPlugin()],
});
