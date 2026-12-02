import type { IncomingMessage, ServerResponse } from 'http';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

const ALLOWED_VOICES = new Set([
  'en-IN-NeerjaNeural',
  'en-IN-PrabhatNeural',
  'en-US-AriaNeural',
  'en-GB-SoniaNeural',
]);

const audioCache = new Map<string, Buffer>();

async function synthesize(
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
    synthesisTimeoutMs: 25000,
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
      const buf = Buffer.concat(chunks);
      if (buf.length > 0) {
        if (audioCache.size > 150) {
          const oldest = audioCache.keys().next().value;
          if (oldest) audioCache.delete(oldest);
        }
        audioCache.set(cacheKey, buf);
      }
      resolve(buf);
    });

    audioStream.on('error', (err: Error) => {
      tts.close();
      reject(err);
    });
  });
}

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    return;
  }

  try {
    let parsed: { text?: string; voice?: string; rate?: number } = {};
    if (req.body && typeof req.body === 'object') {
      parsed = req.body as { text?: string; voice?: string; rate?: number };
    } else if (typeof req.body === 'string') {
      parsed = JSON.parse(req.body || '{}');
    } else {
      const raw = await new Promise<string>((resolve) => {
        let data = '';
        req.on('data', (c) => {
          data += c.toString();
        });
        req.on('end', () => resolve(data));
      });
      parsed = JSON.parse(raw || '{}');
    }

    const text = (parsed.text || '').trim();
    if (!text) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Missing text' }));
      return;
    }

    const voice = parsed.voice || 'en-IN-NeerjaNeural';
    const rateMultiplier = typeof parsed.rate === 'number' ? parsed.rate : 0.96;
    const pct = Math.round((rateMultiplier - 1) * 100);
    const ratePercent = `${pct >= 0 ? '+' : ''}${pct}%`;

    const buffer = await synthesize(text, voice, ratePercent);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(buffer);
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
}
