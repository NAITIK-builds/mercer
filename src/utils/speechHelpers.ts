export interface SpeechRecognitionLike extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

export interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string; confidence?: number };
    };
  };
}

export type NeuralVoiceId =
  | 'en-IN-NeerjaNeural'
  | 'en-IN-PrabhatNeural'
  | 'en-US-AriaNeural'
  | 'en-GB-SoniaNeural';

export const NEURAL_VOICES: {
  id: NeuralVoiceId;
  label: string;
  description: string;
  fallbackLang: string;
  fallbackPitch: number;
}[] = [
  {
    id: 'en-IN-NeerjaNeural',
    label: 'Indian English — Neerja (Neural)',
    description: 'Crisp, natural Indian corporate voice (matches Cognizant campus tests)',
    fallbackLang: 'en-IN',
    fallbackPitch: 1.04,
  },
  {
    id: 'en-IN-PrabhatNeural',
    label: 'Indian English — Prabhat (Neural)',
    description: 'Clear, calm Indian English male presenter voice',
    fallbackLang: 'en-IN',
    fallbackPitch: 0.85,
  },
  {
    id: 'en-US-AriaNeural',
    label: 'US English — Aria (Neural)',
    description: 'Natural American English corporate narrator',
    fallbackLang: 'en-US',
    fallbackPitch: 1.02,
  },
  {
    id: 'en-GB-SoniaNeural',
    label: 'UK English — Sonia (Neural)',
    description: 'Clear British English voice for global client calls',
    fallbackLang: 'en-GB',
    fallbackPitch: 1.02,
  },
];

const VOICE_PREF_KEY = 'cognizant_tts_voice_v1';

export function getPreferredNeuralVoice(): NeuralVoiceId {
  try {
    const saved = localStorage.getItem(VOICE_PREF_KEY) as NeuralVoiceId | null;
    if (saved && NEURAL_VOICES.some((v) => v.id === saved)) return saved;
  } catch {
    // ignore
  }
  return 'en-IN-NeerjaNeural';
}

export function setPreferredNeuralVoice(voice: NeuralVoiceId): void {
  try {
    localStorage.setItem(VOICE_PREF_KEY, voice);
  } catch {
    // ignore
  }
}

export function pickVoiceForSpeaker(speakerLabel?: string): NeuralVoiceId {
  if (!speakerLabel) return getPreferredNeuralVoice();
  const s = speakerLabel.toLowerCase();
  if (s.includes('vikram') || s.includes('rohan') || s.includes('karthik')) {
    return 'en-IN-PrabhatNeural';
  }
  if (s.includes('claire')) {
    return 'en-GB-SoniaNeural';
  }
  if (s.includes('ananya') || s.includes('meera') || s.includes('sneha') || s.includes('devika')) {
    return 'en-IN-NeerjaNeural';
  }
  return getPreferredNeuralVoice();
}

export function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return (ctor as new () => SpeechRecognitionLike) || null;
}

function getVoicesAsync(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    const voices = window.speechSynthesis.getVoices();
    if (voices.length > 0) {
      resolve(voices);
      return;
    }
    const timer = window.setTimeout(() => {
      resolve(window.speechSynthesis.getVoices());
    }, 350);
    window.speechSynthesis.onvoiceschanged = () => {
      window.clearTimeout(timer);
      resolve(window.speechSynthesis.getVoices());
    };
  });
}

/**
 * Selects the closest matching browser SpeechSynthesis voice for the chosen NeuralVoiceId,
 * ensuring voice switching noticeably changes accent/gender even when offline or static-hosted.
 */
export function pickPreferredEnglishVoice(
  voices: SpeechSynthesisVoice[],
  targetVoiceId: NeuralVoiceId = getPreferredNeuralVoice()
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;

  const patternsByVoice: Record<NeuralVoiceId, string[]> = {
    'en-IN-NeerjaNeural': ['Neerja Online', 'Neerja', 'Heera', 'Google हिन्दी', 'en-IN', 'India'],
    'en-IN-PrabhatNeural': ['Prabhat Online', 'Prabhat', 'Ravi', 'Rishi', 'en-IN', 'David', 'Mark', 'Guy', 'Ryan'],
    'en-US-AriaNeural': ['Aria Online', 'Jenny Online', 'Aria', 'Jenny', 'Google US English', 'Zira', 'Samantha'],
    'en-GB-SoniaNeural': ['Sonia Online', 'Libby Online', 'Sonia', 'Libby', 'Google UK English Female', 'Hazel', 'Daniel'],
  };

  const langByVoice: Record<NeuralVoiceId, string> = {
    'en-IN-NeerjaNeural': 'en-IN',
    'en-IN-PrabhatNeural': 'en-IN',
    'en-US-AriaNeural': 'en-US',
    'en-GB-SoniaNeural': 'en-GB',
  };

  // 1. Try exact name/brand pattern matches first
  for (const pattern of patternsByVoice[targetVoiceId]) {
    const found = voices.find(
      (v) =>
        (v.name.toLowerCase().includes(pattern.toLowerCase()) ||
          v.lang.toLowerCase() === pattern.toLowerCase()) &&
        v.lang.toLowerCase().startsWith('en')
    );
    if (found) return found;
  }

  // 2. Match exact locale (en-IN / en-US / en-GB)
  const targetLang = langByVoice[targetVoiceId].toLowerCase();
  const localeMatches = voices.filter((v) => v.lang.toLowerCase().startsWith(targetLang));
  if (localeMatches.length > 0) {
    if (targetVoiceId === 'en-IN-PrabhatNeural' && localeMatches.length > 1) {
      return localeMatches[localeMatches.length - 1];
    }
    return localeMatches[0];
  }

  // 3. Generic English fallback (differentiate male vs female if possible)
  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  if (englishVoices.length > 0) {
    if (targetVoiceId === 'en-IN-PrabhatNeural') {
      return (
        englishVoices.find((v) => /male|david|mark|daniel|george|ravi|prabhat/i.test(v.name)) ||
        englishVoices[englishVoices.length - 1]
      );
    }
    return englishVoices[0];
  }

  return voices[0];
}

// Client-side Blob URL cache so preloaded or replayed clips play instantaneously
const audioBlobUrlCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<string | null>>();
let staticNoApiDetected = false;

async function fetchNeuralAudioUrl(
  text: string,
  voice: NeuralVoiceId,
  rate = 0.96
): Promise<string | null> {
  if (staticNoApiDetected) return null;

  const cacheKey = `${voice}::${rate}::${text}`;
  const cached = audioBlobUrlCache.get(cacheKey);
  if (cached) return cached;

  const existing = inflightRequests.get(cacheKey);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice, rate }),
      });
      if (res.status === 404 || res.status === 405) {
        staticNoApiDetected = true;
        return null;
      }
      if (!res.ok) return null;
      const contentType = res.headers.get('Content-Type') || '';
      if (!contentType.includes('audio')) return null;

      const blob = await res.blob();
      if (!blob || blob.size < 200) return null;
      const url = URL.createObjectURL(blob);
      audioBlobUrlCache.set(cacheKey, url);
      return url;
    } catch {
      return null;
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, promise);
  return promise;
}

/**
 * Silently pre-warms neural audio in the background so playback starts instantly on click.
 */
export async function preloadPrompt(
  text: string,
  voice?: NeuralVoiceId,
  rate = 0.96
): Promise<'neural' | 'browser'> {
  if (typeof window === 'undefined' || !text.trim()) return 'browser';
  const url = await fetchNeuralAudioUrl(text, voice ?? getPreferredNeuralVoice(), rate);
  return url ? 'neural' : 'browser';
}

/**
 * Plays natural Neural TTS audio via /api/tts, with voice-aware fallback to
 * browser SpeechSynthesis when hosted purely statically.
 */
export function speakPrompt(
  text: string,
  options?: {
    rate?: number;
    voice?: NeuralVoiceId;
    onLoading?: () => void;
    onStart?: (engine: 'neural' | 'browser') => void;
    onEnd?: () => void;
    onError?: () => void;
  }
): () => void {
  let cancelled = false;
  let activeAudio: HTMLAudioElement | null = null;
  let finished = false;

  const safeEnd = () => {
    if (!finished) {
      finished = true;
      options?.onEnd?.();
    }
  };

  const voiceId = options?.voice ?? getPreferredNeuralVoice();
  const voiceMeta = NEURAL_VOICES.find((v) => v.id === voiceId) ?? NEURAL_VOICES[0];
  const rate = options?.rate ?? 0.96;

  const fallbackBrowserTts = async () => {
    if (cancelled) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      if (!finished) {
        finished = true;
        options?.onError?.();
      }
      return;
    }
    window.speechSynthesis.cancel();
    const voices = await getVoicesAsync();
    if (cancelled) return;

    const utterance = new SpeechSynthesisUtterance(text);
    const matchedVoice = pickPreferredEnglishVoice(voices, voiceId);
    if (matchedVoice) {
      utterance.voice = matchedVoice;
      utterance.lang = matchedVoice.lang;
    } else {
      utterance.lang = voiceMeta.fallbackLang;
    }
    utterance.rate = rate;
    utterance.pitch = voiceMeta.fallbackPitch;

    utterance.onstart = () => options?.onStart?.('browser');
    utterance.onend = safeEnd;
    utterance.onerror = () => {
      if (!finished) {
        finished = true;
        options?.onError?.();
      }
    };
    window.speechSynthesis.speak(utterance);
  };

  void (async () => {
    options?.onLoading?.();
    const audioUrl = await fetchNeuralAudioUrl(text, voiceId, rate);
    if (cancelled) return;

    if (audioUrl) {
      const audio = new Audio(audioUrl);
      activeAudio = audio;
      audio.onplay = () => options?.onStart?.('neural');
      audio.onended = safeEnd;
      audio.onerror = () => {
        void fallbackBrowserTts();
      };
      try {
        await audio.play();
        return;
      } catch {
        // Autoplay or audio error -> fallback
      }
    }

    await fallbackBrowserTts();
  })();

  return () => {
    cancelled = true;
    finished = true;
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.src = '';
      activeAudio = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  };
}

/**
 * Plays a short Mercer SpeechX style audio cue when recording starts or stops.
 */
export function playCueTone(kind: 'start' | 'stop'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = kind === 'start' ? 880 : 520;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.17);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 250);
  } catch {
    // ignore if audio context blocked
  }
}

export function formatMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
