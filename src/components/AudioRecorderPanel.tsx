import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Lock,
  Mic,
  Play,
  RotateCcw,
  Square,
  Volume2,
} from 'lucide-react';
import {
  AssessmentMode,
  OpenSpeakingQuestion,
  ReadAloudQuestion,
  RepeatSentenceQuestion,
  SpokenResponse,
} from '../types/assessment';
import { scoreSpokenResponse } from '../utils/scoringEngine';
import {
  formatMmSs,
  getSpeechRecognitionCtor,
  playCueTone,
  preloadPrompt,
  speakPrompt,
  SpeechRecognitionLike,
} from '../utils/speechHelpers';

export interface AudioRecorderHandle {
  flushActiveRecording: () => Promise<SpokenResponse | null>;
}

interface AudioRecorderPanelProps {
  question: ReadAloudQuestion | RepeatSentenceQuestion | OpenSpeakingQuestion;
  mode: AssessmentMode;
  mediaStream: MediaStream | null;
  existingResponse?: SpokenResponse;
  onSaveResponse: (response: SpokenResponse) => void;
}

export const AudioRecorderPanel = React.forwardRef<
  AudioRecorderHandle,
  AudioRecorderPanelProps
>(({
  question,
  mode,
  mediaStream,
  existingResponse,
  onSaveResponse,
}, ref) => {
  const [phase, setPhase] = useState<
    'idle' | 'loading_prompt' | 'playing_prompt' | 'prep' | 'recording' | 'saving' | 'done'
  >(() => {
    if (existingResponse) return 'done';
    if (
      mode === 'exam' &&
      (question.kind === 'read_aloud' || question.kind === 'open_speaking')
    ) {
      return 'prep';
    }
    return 'idle';
  });
  const [secondsLeft, setSecondsLeft] = useState(question.prepSeconds);
  const [audioPlayedCount, setAudioPlayedCount] = useState(
    existingResponse?.audioPlayedCount ?? 0
  );
  const [liveTranscript, setLiveTranscript] = useState(
    existingResponse?.transcript ?? ''
  );
  const [micLevel, setMicLevel] = useState(0);
  const [recordElapsed, setRecordElapsed] = useState(0);
  const [speechSupported] = useState(() => Boolean(getSpeechRecognitionCtor()));
  const [manualTextFallback, setManualTextFallback] = useState('');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const accumulatedTranscriptRef = useRef<string>(existingResponse?.transcript ?? '');
  const finalTranscriptRef = useRef<string>(existingResponse?.transcript ?? '');
  const recordStartTimeRef = useRef<number>(0);
  const cancelTtsRef = useRef<(() => void) | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const unmountedRef = useRef<boolean>(false);
  const isRecordingActiveRef = useRef<boolean>(false);
  const promptStartedRef = useRef<boolean>(false);
  const cancelActiveSaveRef = useRef<(() => void) | null>(null);
  const audioStopResolverRef = useRef<((url?: string) => void) | null>(null);
  const speechEndResolverRef = useRef<(() => void) | null>(null);
  const activeStopPromiseRef = useRef<Promise<SpokenResponse | null> | null>(null);
  const firstSpeechAtRef = useRef<number | null>(null);
  const lastSpeechAtRef = useRef<number | null>(null);
  const confidenceSamplesRef = useRef<number[]>([]);

  useImperativeHandle(ref, () => ({
    flushActiveRecording: async () => {
      if (activeStopPromiseRef.current) {
        return activeStopPromiseRef.current;
      }
      if (isRecordingActiveRef.current) {
        return stopRecording();
      }
      return null;
    },
  }));

  useEffect(() => {
    unmountedRef.current = false;
    if (question.kind === 'repeat_sentence') {
      void preloadPrompt(question.audioText, undefined, 0.94);
    }

    return () => {
      unmountedRef.current = true;
      cleanupActiveCapture();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question.id]);

  const cleanupActiveCapture = () => {
    isRecordingActiveRef.current = false;
    if (cancelActiveSaveRef.current) {
      cancelActiveSaveRef.current();
      cancelActiveSaveRef.current = null;
    }
    if (cancelTtsRef.current) {
      cancelTtsRef.current();
      cancelTtsRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      try {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
  };

  // Pure timer tick for prep and recording phases (React StrictMode safe)
  useEffect(() => {
    if (phase !== 'prep' && phase !== 'recording') return;

    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
      if (phase === 'recording') {
        setRecordElapsed((e) => e + 1);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [phase]);

  // Trigger phase transitions cleanly when countdown reaches 0
  useEffect(() => {
    if (secondsLeft !== 0) return;
    if (phase === 'prep') {
      void startRecording();
    } else if (phase === 'recording') {
      void stopRecording();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, secondsLeft]);

  const startVolumeMeter = (stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const loop = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setMicLevel(Math.min(100, Math.round(avg * 2.3)));
        animFrameRef.current = requestAnimationFrame(loop);
      };
      loop();
    } catch {
      // ignore if audio context blocked
    }
  };

  const handlePlayRepeatPrompt = () => {
    if (question.kind !== 'repeat_sentence') return;
    if (mode === 'exam' && audioPlayedCount >= 1) return;

    promptStartedRef.current = false;
    setPhase('loading_prompt');
    cancelTtsRef.current = speakPrompt(question.audioText, {
      rate: 0.94,
      onLoading: () => {
        if (!unmountedRef.current) setPhase('loading_prompt');
      },
      onStart: () => {
        if (unmountedRef.current) return;
        promptStartedRef.current = true;
        setAudioPlayedCount((c) => c + 1);
        setPhase('playing_prompt');
      },
      onEnd: () => {
        if (unmountedRef.current) return;
        setSecondsLeft(question.prepSeconds);
        setPhase('prep');
      },
      onError: () => {
        if (unmountedRef.current) return;
        if (!promptStartedRef.current) {
          setPhase('idle');
          return;
        }
        setSecondsLeft(question.prepSeconds);
        setPhase('prep');
      },
    });
  };

  const startPrep = () => {
    setSecondsLeft(question.prepSeconds);
    setPhase('prep');
  };

  const launchSpeechRecognitionSession = () => {
    const RecCtor = getSpeechRecognitionCtor();
    if (!RecCtor || !isRecordingActiveRef.current || unmountedRef.current) return;

    const rec = new RecCtor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-IN';
    let sessionLatest = '';

    rec.onresult = (event) => {
      const now = Date.now();
      if (!firstSpeechAtRef.current) firstSpeechAtRef.current = now;
      lastSpeechAtRef.current = now;

      let combined = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        combined += result[0].transcript + ' ';
        if (result.isFinal && typeof result[0].confidence === 'number' && result[0].confidence > 0) {
          confidenceSamplesRef.current.push(result[0].confidence * 100);
        }
      }
      sessionLatest = combined.trim();
      const full = [accumulatedTranscriptRef.current, sessionLatest]
        .filter(Boolean)
        .join(' ')
        .trim();
      finalTranscriptRef.current = full;
      if (!unmountedRef.current) {
        setLiveTranscript(full);
      }
    };

    rec.onerror = () => {
      // MediaRecorder continues recording audio cleanly
    };

    rec.onend = () => {
      if (sessionLatest) {
        accumulatedTranscriptRef.current = [
          accumulatedTranscriptRef.current,
          sessionLatest,
        ]
          .filter(Boolean)
          .join(' ')
          .trim();
        finalTranscriptRef.current = accumulatedTranscriptRef.current;
      }
      if (speechEndResolverRef.current) {
        const resolve = speechEndResolverRef.current;
        speechEndResolverRef.current = null;
        resolve();
        return;
      }
      if (isRecordingActiveRef.current && !unmountedRef.current) {
        launchSpeechRecognitionSession();
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      // ignore
    }
  };

  const startRecording = async () => {
    if (isRecordingActiveRef.current || unmountedRef.current) return;
    isRecordingActiveRef.current = true;

    let activeStream = mediaStream;
    if (!activeStream || activeStream.getAudioTracks().length === 0) {
      try {
        activeStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (unmountedRef.current || !isRecordingActiveRef.current) {
          activeStream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = activeStream;
      } catch {
        activeStream = null;
      }
    }

    accumulatedTranscriptRef.current = '';
    finalTranscriptRef.current = '';
    firstSpeechAtRef.current = null;
    lastSpeechAtRef.current = null;
    confidenceSamplesRef.current = [];
    setLiveTranscript('');
    setRecordElapsed(0);
    setSecondsLeft(question.recordSeconds);
    recordStartTimeRef.current = Date.now();
    playCueTone('start');
    setPhase('recording');

    if (activeStream) {
      startVolumeMeter(activeStream);
      try {
        chunksRef.current = [];
        const audioOnlyStream = new MediaStream(activeStream.getAudioTracks());
        const recorder = new MediaRecorder(audioOnlyStream);
        mediaRecorderRef.current = recorder;
        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };
        recorder.onstop = () => {
          const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
          const audioUrl = URL.createObjectURL(blob);
          if (audioStopResolverRef.current) {
            const resolve = audioStopResolverRef.current;
            audioStopResolverRef.current = null;
            resolve(audioUrl);
          }
        };
        recorder.start();
      } catch {
        mediaRecorderRef.current = null;
      }
    }

    launchSpeechRecognitionSession();
  };

  const stopRecording = (): Promise<SpokenResponse | null> => {
    if (activeStopPromiseRef.current) return activeStopPromiseRef.current;
    if (!isRecordingActiveRef.current) return Promise.resolve(null);
    isRecordingActiveRef.current = false;
    playCueTone('stop');

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    setMicLevel(0);
    setPhase('saving');

    let cancelled = false;
    cancelActiveSaveRef.current = () => {
      cancelled = true;
    };

    const runStop = async (): Promise<SpokenResponse | null> => {
      // Wait for SpeechRecognition to flush its final words (max 400ms)
      const speechFlushPromise = new Promise<void>((resolve) => {
        if (!recognitionRef.current) {
          resolve();
          return;
        }
        const timeout = window.setTimeout(() => {
          speechEndResolverRef.current = null;
          resolve();
        }, 400);

        speechEndResolverRef.current = () => {
          window.clearTimeout(timeout);
          resolve();
        };
        try {
          recognitionRef.current.stop();
        } catch {
          window.clearTimeout(timeout);
          speechEndResolverRef.current = null;
          resolve();
        }
      });

      // Wait for MediaRecorder to emit final audio blob URL
      const audioStopPromise = new Promise<string | undefined>((resolve) => {
        const rec = mediaRecorderRef.current;
        if (!rec || rec.state !== 'recording') {
          resolve(undefined);
          return;
        }
        const timeout = window.setTimeout(() => {
          audioStopResolverRef.current = null;
          resolve(undefined);
        }, 1000);

        audioStopResolverRef.current = (url?: string) => {
          window.clearTimeout(timeout);
          resolve(url);
        };
        try {
          rec.stop();
        } catch {
          window.clearTimeout(timeout);
          audioStopResolverRef.current = null;
          resolve(undefined);
        }
      });

      const [, audioUrl] = await Promise.all([speechFlushPromise, audioStopPromise]);
      activeStopPromiseRef.current = null;
      if (cancelled || unmountedRef.current) return null;

      const elapsed = Math.max(
        1,
        Math.round((Date.now() - recordStartTimeRef.current) / 1000)
      );
      const activeSpeakingSeconds =
        firstSpeechAtRef.current && lastSpeechAtRef.current
          ? Math.max(
              1,
              Math.round((lastSpeechAtRef.current - firstSpeechAtRef.current) / 1000) + 1
            )
          : elapsed;
      const avgConfidence =
        confidenceSamplesRef.current.length > 0
          ? confidenceSamplesRef.current.reduce((a, b) => a + b, 0) /
            confidenceSamplesRef.current.length
          : undefined;
      const transcript = finalTranscriptRef.current.trim();
      const scored = scoreSpokenResponse(
        question,
        transcript,
        elapsed,
        audioUrl,
        audioPlayedCount,
        {
          activeSpeakingSeconds,
          speechConfidence: avgConfidence,
        }
      );
      onSaveResponse(scored);
      setPhase('done');
      return scored;
    };

    activeStopPromiseRef.current = runStop();
    return activeStopPromiseRef.current;
  };

  const handleSaveManualFallback = () => {
    const txt = manualTextFallback.trim();
    if (!txt) return;
    const scored = scoreSpokenResponse(
      question,
      txt,
      Math.max(5, Math.round(txt.split(/\s+/).length / 2.2)),
      existingResponse?.audioUrl,
      audioPlayedCount
    );
    onSaveResponse(scored);
    setLiveTranscript(txt);
    setPhase('done');
  };

  const isLockedInExam = mode === 'exam' && phase === 'done';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Question Prompt Box */}
      {question.kind === 'read_aloud' && (
        <div
          style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderLeft: '4px solid #1248a8',
            borderRadius: '8px',
            padding: '20px 22px',
          }}
        >
          <div style={{ fontSize: '11.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#1248a8', marginBottom: '8px' }}>
            Sentence to Read Aloud
          </div>
          <div style={{ fontSize: '19px', fontWeight: 600, lineHeight: 1.55, color: '#0f172a' }}>
            “{question.promptText}”
          </div>
          {mode === 'practice' && (
            <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12px', color: '#4e5d73', fontWeight: 600 }}>Key Focus Words:</span>
              {question.focusPhonemes.map((word) => (
                <span
                  key={word}
                  style={{
                    fontSize: '12px',
                    background: '#e0f2fe',
                    color: '#0369a1',
                    padding: '2px 8px',
                    borderRadius: '999px',
                    fontWeight: 600,
                  }}
                >
                  {word}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {question.kind === 'repeat_sentence' && (
        <div
          style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderLeft: '4px solid #1248a8',
            borderRadius: '8px',
            padding: '20px 22px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', color: '#1248a8', marginBottom: '4px' }}>
                Audio Prompt — Repeat Verbatim
              </div>
              <div style={{ fontSize: '13.5px', color: '#4e5d73' }}>
                {mode === 'exam'
                  ? 'Audio can be played only ONCE. Recording starts automatically after playback.'
                  : 'Practice Mode: You may replay the audio if needed.'}
              </div>
            </div>

            <button
              className={`btn ${phase === 'playing_prompt' || phase === 'loading_prompt' ? 'btn-amber' : 'btn-primary'}`}
              disabled={
                phase === 'loading_prompt' ||
                phase === 'playing_prompt' ||
                phase === 'recording' ||
                phase === 'saving' ||
                (mode === 'exam' && audioPlayedCount >= 1)
              }
              onClick={handlePlayRepeatPrompt}
            >
              {mode === 'exam' && audioPlayedCount >= 1 && phase !== 'loading_prompt' && phase !== 'playing_prompt' ? (
                <>
                  <Lock size={15} /> Played (1/1)
                </>
              ) : phase === 'loading_prompt' ? (
                <>
                  <Loader2 size={15} className="spin" /> Loading Audio...
                </>
              ) : phase === 'playing_prompt' ? (
                <>
                  <span className="eq-bars" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </span>
                  Playing Audio...
                </>
              ) : (
                <>
                  <Play size={15} /> Play Prompt
                </>
              )}
            </button>
          </div>

          {mode === 'practice' && phase === 'done' && (
            <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px dashed #cbd5e1', fontSize: '13px', color: '#334155' }}>
              <strong>Reference Sentence:</strong> “{question.audioText}”
            </div>
          )}
        </div>
      )}

      {question.kind === 'open_speaking' && (
        <div
          style={{
            background: '#f8fafc',
            border: '1px solid #cbd5e1',
            borderLeft: '4px solid #1248a8',
            borderRadius: '8px',
            padding: '20px 22px',
          }}
        >
          <div style={{ fontSize: '11.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#1248a8', marginBottom: '8px' }}>
            Speaking Topic ({question.prepSeconds}s Prep • {question.recordSeconds}s Speak)
          </div>
          <div style={{ fontSize: '17.5px', fontWeight: 600, lineHeight: 1.5, color: '#0f172a', marginBottom: '12px' }}>
            {question.topicPrompt}
          </div>
          <div style={{ fontSize: '12.5px', color: '#4e5d73' }}>
            <strong>Suggested structure:</strong>
            <ul style={{ margin: '6px 0 0', paddingLeft: '18px', lineHeight: 1.6 }}>
              {question.bulletHints.map((hint, idx) => (
                <li key={idx}>{hint}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Recorder Control Box */}
      <div
        style={{
          border: '1px solid #dbe2ea',
          borderRadius: '10px',
          padding: '18px 20px',
          background: '#ffffff',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            {phase === 'idle' && (
              <>
                {question.kind === 'repeat_sentence' ? (
                  <button
                    className="btn btn-outline"
                    disabled={mode === 'exam' && audioPlayedCount === 0}
                    onClick={() => void startRecording()}
                  >
                    <Mic size={15} /> {audioPlayedCount === 0 && mode === 'exam' ? 'Play Prompt First' : 'Start Recording'}
                  </button>
                ) : (
                  <>
                    <button className="btn btn-outline" onClick={startPrep}>
                      Start {question.prepSeconds}s Prep Timer
                    </button>
                    <button className="btn btn-primary" onClick={() => void startRecording()}>
                      <Mic size={15} /> Start Recording Now
                    </button>
                  </>
                )}
              </>
            )}

            {phase === 'loading_prompt' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#1248a8', fontWeight: 600, fontSize: '14px' }}>
                <Loader2 size={17} className="spin" /> Preparing neural audio prompt...
              </div>
            )}

            {phase === 'playing_prompt' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '9px', color: '#b45309', fontWeight: 600, fontSize: '14px' }}>
                <Volume2 size={18} /> Listen carefully — recording starts right after playback...
              </div>
            )}

            {phase === 'prep' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span
                  className="mono"
                  style={{
                    background: '#fef3c7',
                    color: '#b45309',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    fontWeight: 700,
                    fontSize: '14px',
                  }}
                >
                  Prep: {formatMmSs(secondsLeft)}
                </span>
                <button className="btn btn-primary" onClick={() => void startRecording()}>
                  <Mic size={15} /> Skip Prep & Record Now
                </button>
              </div>
            )}

            {phase === 'recording' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <button
                  className="btn btn-danger recording-pulse"
                  onClick={() => void stopRecording()}
                >
                  <Square size={14} /> Stop & Save ({formatMmSs(secondsLeft)} left)
                </button>
                <span style={{ fontSize: '12.5px', color: '#dc2626', fontWeight: 600 }}>
                  Recording in progress ({recordElapsed}s)... Speak clearly
                </span>
              </div>
            )}

            {phase === 'saving' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#1248a8', fontWeight: 600, fontSize: '14px' }}>
                <Loader2 size={17} className="spin" /> Finalizing transcript & saving response...
              </div>
            )}

            {phase === 'done' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    color: '#15803d',
                    background: '#dcfce7',
                    padding: '6px 12px',
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: 600,
                  }}
                >
                  <CheckCircle2 size={15} /> Response Saved
                </span>

                {!isLockedInExam && (
                  <button
                    className="btn btn-outline"
                    onClick={() => {
                      setLiveTranscript('');
                      accumulatedTranscriptRef.current = '';
                      finalTranscriptRef.current = '';
                      setPhase('idle');
                    }}
                  >
                    <RotateCcw size={14} /> Re-record (Practice Mode)
                  </button>
                )}

                {isLockedInExam && (
                  <span style={{ fontSize: '12px', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <Lock size={13} /> Locked after recording (Exam Mode)
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="mono" style={{ fontSize: '12.5px', color: '#4e5d73' }}>
            Max Time: {formatMmSs(question.recordSeconds)}
          </div>
        </div>

        {/* Live Waveform Meter while recording */}
        {phase === 'recording' && (
          <div>
            <div style={{ height: '8px', background: '#f1f5f9', borderRadius: '999px', overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  width: `${micLevel}%`,
                  background: 'linear-gradient(90deg, #ef4444, #f97316)',
                  transition: 'width 0.08s linear',
                }}
              />
            </div>
          </div>
        )}

        {/* Captured Transcript / Playback */}
        {(liveTranscript || existingResponse?.audioUrl) && (
          <div style={{ background: '#f8fafc', borderRadius: '8px', padding: '12px 14px', border: '1px solid #e2e8f0' }}>
            {liveTranscript && (
              <div style={{ fontSize: '13px', color: '#1e293b', marginBottom: existingResponse?.audioUrl ? '10px' : 0 }}>
                <strong style={{ color: '#1248a8' }}>Speech-to-Text Capture:</strong> “{liveTranscript}”
              </div>
            )}
            {existingResponse?.audioUrl && phase === 'done' && (
              <audio controls src={existingResponse.audioUrl} style={{ width: '100%', height: '34px' }} />
            )}
          </div>
        )}

        {/* Optional fallback if browser lacks Web Speech API OR captured 0 words */}
        {(!speechSupported || (phase === 'done' && !liveTranscript)) && phase !== 'recording' && phase !== 'saving' && (
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '8px', padding: '12px', fontSize: '12.5px' }}>
            <div style={{ fontWeight: 600, color: '#92400e', marginBottom: '6px' }}>
              {!speechSupported
                ? 'Browser Speech-to-Text unavailable (Audio still records). Type what you spoke for instant scoring:'
                : 'No speech words detected by Speech-to-Text. Verify mic input or type what you spoke to score:'}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                placeholder="Type spoken sentence..."
                value={manualTextFallback}
                onChange={(e) => setManualTextFallback(e.target.value)}
                style={{
                  flex: 1,
                  padding: '7px 10px',
                  borderRadius: '6px',
                  border: '1px solid #fcd34d',
                  fontSize: '13px',
                }}
              />
              <button className="btn btn-amber" onClick={handleSaveManualFallback}>
                Save Text
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
AudioRecorderPanel.displayName = 'AudioRecorderPanel';
