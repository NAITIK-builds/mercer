import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';

interface NodeLikeReq {
  method?: string;
  body?: unknown;
  on: (event: string, listener: (chunk: Uint8Array | string) => void) => void;
}

interface NodeLikeRes {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (data?: Uint8Array | string) => void;
}

const ALLOWED_VOICES = new Set([
  'en-IN-NeerjaNeural',
  'en-IN-PrabhatNeural',
  'en-US-AriaNeural',
  'en-GB-SoniaNeural',
]);

const audioCache = new Map<string, Uint8Array>();

function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  const totalLength = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

async function synthesize(
  text: string,
  voice: string,
  ratePercent: string
): Promise<Uint8Array> {
  const safeVoice = ALLOWED_VOICES.has(voice) ? voice : 'en-IN-NeerjaNeural';
  const cacheKey = `${safeVoice}::${ratePercent}::${text}`;
  const cached = audioCache.get(cacheKey);
  if (cached) return cached;

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 10000,
    synthesisTimeoutMs: 25000,
  });

  await tts.setMetadata(safeVoice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);

  return await new Promise<Uint8Array>((resolve, reject) => {
    const chunks: Uint8Array[] = [];
    const { audioStream } = tts.toStream(text, { rate: ratePercent });

    audioStream.on('data', (chunk: Uint8Array) => {
      chunks.push(chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk));
    });

    audioStream.on('end', () => {
      tts.close();
      const merged = concatUint8Arrays(chunks);
      if (merged.byteLength > 0) {
        if (audioCache.size > 150) {
          const oldest = audioCache.keys().next().value;
          if (oldest) audioCache.delete(oldest);
        }
        audioCache.set(cacheKey, merged);
      }
      resolve(merged);
    });

    audioStream.on('error', (err: Error) => {
      tts.close();
      reject(err);
    });
  });
}

export default async function handler(req: NodeLikeReq, res: NodeLikeRes) {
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
      const decoder = new TextDecoder();
      const raw = await new Promise<string>((resolve) => {
        let data = '';
        req.on('data', (c) => {
          data += typeof c === 'string' ? c : decoder.decode(c, { stream: true });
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

    const audioBytes = await synthesize(text, voice, ratePercent);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(audioBytes.byteLength));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.end(audioBytes);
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
