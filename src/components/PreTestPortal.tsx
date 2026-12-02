import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  History,
  Loader2,
  Mic,
  MonitorCheck,
  Play,
  ShieldAlert,
  Square,
  Volume2,
  XCircle,
} from 'lucide-react';
import { ASSESSMENT_SECTIONS, POOL_TOTALS, SESSION_COUNTS } from '../data/assessmentData';
import { AssessmentMode, AssessmentReport, CandidateProfile } from '../types/assessment';
import {
  formatMmSs,
  getPreferredNeuralVoice,
  getSpeechRecognitionCtor,
  NEURAL_VOICES,
  NeuralVoiceId,
  preloadPrompt,
  setPreferredNeuralVoice,
  speakPrompt,
  SpeechRecognitionLike,
} from '../utils/speechHelpers';
import { BrandHeader } from './BrandHeader';

interface PreTestPortalProps {
  onStartExam: (profile: CandidateProfile, stream: MediaStream | null) => void;
  pastReports: AssessmentReport[];
  onViewPastReport: (report: AssessmentReport) => void;
}

export const PreTestPortal: React.FC<PreTestPortalProps> = ({
  onStartExam,
  pastReports,
  onViewPastReport,
}) => {
  const [step, setStep] = useState<'instructions' | 'system_check'>('instructions');
  const [name, setName] = useState('Candidate');
  const [supersetId, setSupersetId] = useState('CTS-2027-AT-1042');
  const [email, setEmail] = useState('student@college.edu');
  const [college, setCollege] = useState('Campus Hiring Drive 2027');
  const [mode, setMode] = useState<AssessmentMode>('exam');
  const [agreedRules, setAgreedRules] = useState(false);

  // System Check states
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState(0);
  const [micTested, setMicTested] = useState(false);
  const [speakerTested, setSpeakerTested] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [voiceEngine, setVoiceEngine] = useState<'neural' | 'browser' | null>(null);
  const [isPreparingDevices, setIsPreparingDevices] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [selectedVoice, setSelectedVoice] = useState<NeuralVoiceId>(() =>
    getPreferredNeuralVoice()
  );
  const [isTestingMic, setIsTestingMic] = useState(false);
  const [samplePlaybackUrl, setSamplePlaybackUrl] = useState<string | null>(null);
  const [sampleTranscript, setSampleTranscript] = useState('');
  const [cameraOk, setCameraOk] = useState(false);
  const [micOk, setMicOk] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const cancelVoiceTestRef = useRef<(() => void) | null>(null);
  const micSampleTimerRef = useRef<number | null>(null);
  const micSampleRecorderRef = useRef<MediaRecorder | null>(null);
  const micSampleRecRef = useRef<SpeechRecognitionLike | null>(null);
  const unmountedRef = useRef(false);

  const speechApiAvailable = Boolean(getSpeechRecognitionCtor());

  const stopSampleMicTest = () => {
    if (micSampleTimerRef.current) {
      window.clearTimeout(micSampleTimerRef.current);
      micSampleTimerRef.current = null;
    }
    if (micSampleRecorderRef.current && micSampleRecorderRef.current.state === 'recording') {
      try {
        micSampleRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    if (micSampleRecRef.current) {
      try {
        micSampleRecRef.current.stop();
      } catch {
        // ignore
      }
      micSampleRecRef.current = null;
    }
  };

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (cancelVoiceTestRef.current) cancelVoiceTestRef.current();
      stopSampleMicTest();
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [stream, step]);

  const requestDevices = async () => {
    setMediaError(null);
    setIsPreparingDevices(true);
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = media;
      setStream(media);
      setCameraOk(media.getVideoTracks().length > 0);
      setMicOk(media.getAudioTracks().length > 0);

      // Attach live volume meter
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(media);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / data.length;
        setMicLevel(Math.min(100, Math.round(avg * 2.2)));
        animFrameRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Try audio-only fallback if no webcam
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = audioOnly;
        setStream(audioOnly);
        setCameraOk(false);
        setMicOk(true);
        setMediaError('Webcam not detected or denied. Microphone is ready — webcam proctoring will run in simulated mode.');
      } catch {
        setCameraOk(false);
        setMicOk(false);
        setMediaError(
          'Could not access camera or microphone. Please allow microphone permission in your browser address bar, or proceed in Practice Mode with text fallback.'
        );
      }
    } finally {
      setIsPreparingDevices(false);
    }
  };

  useEffect(() => {
    if (step === 'system_check' && !streamRef.current) {
      void requestDevices();
    }
  }, [step]);

  const runSampleMicCheck = () => {
    if (!streamRef.current) return;
    stopSampleMicTest();
    setIsTestingMic(true);
    setSampleTranscript('');
    setSamplePlaybackUrl(null);

    const audioStream = new MediaStream(streamRef.current.getAudioTracks());
    const recorder = new MediaRecorder(audioStream);
    micSampleRecorderRef.current = recorder;
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      if (unmountedRef.current) return;
      const blob = new Blob(chunks, { type: 'audio/webm' });
      const url = URL.createObjectURL(blob);
      setSamplePlaybackUrl(url);
      setIsTestingMic(false);
      setMicTested(true);
    };

    const RecCtor = getSpeechRecognitionCtor();
    let rec: SpeechRecognitionLike | null = null;
    if (RecCtor) {
      rec = new RecCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-IN';
      rec.onresult = (evt) => {
        if (unmountedRef.current) return;
        let txt = '';
        for (let i = 0; i < evt.results.length; i++) {
          txt += evt.results[i][0].transcript + ' ';
        }
        setSampleTranscript(txt.trim());
      };
      micSampleRecRef.current = rec;
      try {
        rec.start();
      } catch {
        // ignore
      }
    }

    recorder.start();
    micSampleTimerRef.current = window.setTimeout(() => {
      if (recorder.state === 'recording') recorder.stop();
      if (rec) {
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
    }, 5000);
  };

  const handleLaunch = () => {
    if (cancelVoiceTestRef.current) cancelVoiceTestRef.current();
    stopSampleMicTest();
    if (mode === 'exam' && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    onStartExam(
      {
        name: name.trim() || 'Candidate',
        supersetId: supersetId.trim() || 'CTS-2027-AT',
        email: email.trim() || 'candidate@cognizant-drive.com',
        college: college.trim() || 'Campus Hiring 2027',
        drive: 'Cognizant Campus Hiring 2027 – Analyst Trainee',
        mode,
      },
      streamRef.current
    );
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <BrandHeader showSupportBadge />

      <main style={{ maxWidth: '1200px', width: '100%', margin: '26px auto', padding: '0 24px 48px', flex: 1 }}>
        {step === 'instructions' ? (
          <div className="pretest-grid">
            {/* Left Column: Official Assessment Overview & Rules */}
            <div className="card" style={{ overflow: 'hidden' }}>
              <div
                style={{
                  background: 'linear-gradient(135deg, #0b1f44 0%, #102a5c 52%, #1248a8 100%)',
                  color: '#ffffff',
                  padding: '26px 28px',
                  position: 'relative',
                }}
              >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: 'rgba(0, 180, 216, 0.16)', border: '1px solid rgba(0, 180, 216, 0.38)', padding: '4px 10px', borderRadius: '999px', fontSize: '11.5px', letterSpacing: '0.06em', textTransform: 'uppercase', color: '#7dd3fc', fontWeight: 700 }}>
                  Mercer Mettl Communication Assessment Simulator
                </div>
                <h1 style={{ margin: '10px 0 6px', fontSize: '23px', fontWeight: 800, letterSpacing: '-0.02em' }}>
                  Cognizant Campus Hiring 2027 – Analyst Trainee
                </h1>
                <p style={{ margin: 0, fontSize: '13.5px', color: '#cbd5e1', lineHeight: 1.5 }}>
                  Authentic 60-minute, 4-section practice environment modeled on Mercer Secure Browser (MSB) & SpeechX.
                </p>
              </div>

              <div style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: '22px' }}>
                {/* Duration & Section Summary Table */}
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px', flexWrap: 'wrap', gap: '8px' }}>
                    <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <FileText size={17} color="#1248a8" />
                      1. Assessment Structure (60 Minutes | 4 Sections)
                    </h2>
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        background: '#eff6ff',
                        color: '#1248a8',
                        border: '1px solid #bfdbfe',
                        padding: '4px 11px',
                        borderRadius: '999px',
                      }}
                    >
                      56 Items (Shuffled from {POOL_TOTALS.pronunciation + POOL_TOTALS.repeat + POOL_TOTALS.openSpeaking + POOL_TOTALS.grammar + POOL_TOTALS.listening}-Q Bank)
                    </span>
                  </div>

                  <div style={{ border: '1px solid #e2e8f0', borderRadius: '10px', overflow: 'hidden' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                          <th style={{ padding: '11px 15px', fontWeight: 600 }}>Section</th>
                          <th style={{ padding: '11px 15px', fontWeight: 600 }}>Question Format (Freshly Shuffled)</th>
                          <th style={{ padding: '11px 15px', fontWeight: 600, textAlign: 'right' }}>Time Limit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ASSESSMENT_SECTIONS.map((sec, idx) => (
                          <tr
                            key={sec.id}
                            style={{
                              borderBottom: idx < ASSESSMENT_SECTIONS.length - 1 ? '1px solid #f1f5f9' : 'none',
                              background: idx % 2 === 1 ? '#fafbfd' : '#ffffff',
                            }}
                          >
                            <td style={{ padding: '12px 15px', fontWeight: 700, color: '#0b1f44' }}>{sec.name}</td>
                            <td style={{ padding: '12px 15px', color: '#475569', fontSize: '13px' }}>
                              {sec.id === 'pronunciation' && `${SESSION_COUNTS.pronunciation} Read-Aloud Sentences (Pool: ${POOL_TOTALS.pronunciation})`}
                              {sec.id === 'speaking' && `${SESSION_COUNTS.repeat} Repeat Sentences + ${SESSION_COUNTS.openSpeaking} Open Speaking (Pool: ${POOL_TOTALS.repeat + POOL_TOTALS.openSpeaking})`}
                              {sec.id === 'grammar' && `${SESSION_COUNTS.grammarStandalone + 3} MCQs incl. Reading Comp. (Pool: ${POOL_TOTALS.grammar})`}
                              {sec.id === 'listening' && `${SESSION_COUNTS.listeningClips * 3} MCQs across ${SESSION_COUNTS.listeningClips} Single-Play Clips (Pool: ${POOL_TOTALS.listening})`}
                            </td>
                            <td style={{ padding: '12px 15px', textAlign: 'right', fontWeight: 700, color: '#1248a8' }} className="mono">
                              {formatMmSs(sec.durationSeconds)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Important Assessment Rules from Cognizant PDF */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
                  <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '10px', padding: '15px 17px' }}>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#15803d', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <CheckCircle2 size={16} /> Do’s (Official Guidelines)
                    </div>
                    <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12.5px', color: '#166534', lineHeight: 1.65 }}>
                      <li>Take the assessment in a quiet, well-lit space with a plain background.</li>
                      <li>Speak loudly and clearly; place mic 2–3 inches to one side of your mouth.</li>
                      <li>Review completed/pending section summary before final Finish Test.</li>
                      <li>Complete all 4 time-bound sections in one sitting.</li>
                    </ul>
                  </div>

                  <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '15px 17px' }}>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#b91c1c', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <XCircle size={16} /> Don’ts & Proctoring Rules
                    </div>
                    <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '12.5px', color: '#991b1b', lineHeight: 1.65 }}>
                      <li><strong>DO NOT press F5 or Refresh</strong> — simulates auto-submit warning.</li>
                      <li><strong>Listening audio plays ONLY ONCE</strong> in Exam Mode.</li>
                      <li>Do not switch screens/tabs, cover webcam, or leave your seat.</li>
                      <li>Do not click Finish Test until all 4 sections are completed.</li>
                    </ul>
                  </div>
                </div>

                {/* Past Attempts History if any */}
                {pastReports.length > 0 && (
                  <div style={{ border: '1px solid #dbe2ea', borderRadius: '8px', padding: '14px 16px', background: '#fafbfd' }}>
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#172334', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <History size={16} color="#1248a8" /> Previous Practice Reports ({pastReports.length})
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {pastReports.slice(0, 3).map((rpt) => (
                        <div
                          key={rpt.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            background: '#ffffff',
                            border: '1px solid #e2e8f0',
                            borderRadius: '6px',
                            padding: '8px 12px',
                            fontSize: '13px',
                          }}
                        >
                          <div>
                            <strong>{rpt.overallScore}%</strong> ({rpt.cefrLevel} • GSE {rpt.gseScore}) —{' '}
                            <span style={{ color: '#4e5d73' }}>
                              {new Date(rpt.completedAt).toLocaleString()}
                            </span>
                          </div>
                          <button className="btn btn-outline" style={{ padding: '4px 10px', fontSize: '12px' }} onClick={() => onViewPastReport(rpt)}>
                            View Report
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Candidate Login & Mode Setup */}
            <div className="card" style={{ padding: '24px 26px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <h2 style={{ margin: '0 0 4px', fontSize: '17.5px', fontWeight: 800, color: '#0b1f44', letterSpacing: '-0.01em' }}>
                  Candidate Verification
                </h2>
                <p style={{ margin: 0, fontSize: '12.5px', color: '#475569' }}>
                  Enter your details as received from Superset (<span className="mono">notifications@email.joinsuperset.com</span>).
                </p>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>
                  Full Name
                  <input
                    className="mettl-input"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>

                <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>
                  Superset Candidate ID
                  <input
                    className="mettl-input"
                    type="text"
                    value={supersetId}
                    onChange={(e) => setSupersetId(e.target.value)}
                  />
                </label>

                <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>
                  Registered Email
                  <input
                    className="mettl-input"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>

                <label style={{ fontSize: '12.5px', fontWeight: 600, color: '#334155' }}>
                  College / Batch
                  <input
                    className="mettl-input"
                    type="text"
                    value={college}
                    onChange={(e) => setCollege(e.target.value)}
                  />
                </label>
              </div>

              {/* Mode Selector */}
              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a', marginBottom: '8px' }}>
                  Simulation Mode
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '9px' }}>
                  <button
                    type="button"
                    onClick={() => setMode('exam')}
                    style={{
                      padding: '11px',
                      borderRadius: '10px',
                      border: mode === 'exam' ? '2px solid #1248a8' : '1.5px solid #e2e8f0',
                      background: mode === 'exam' ? '#eff6ff' : '#ffffff',
                      textAlign: 'left',
                      cursor: 'pointer',
                      transition: 'all 0.14s ease',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13px', color: '#0b1f44' }}>Strict Exam Mode</div>
                    <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px', lineHeight: 1.4 }}>
                      1-play audio lock, fullscreen, tab alerts, sequential lock.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMode('practice')}
                    style={{
                      padding: '11px',
                      borderRadius: '10px',
                      border: mode === 'practice' ? '2px solid #1248a8' : '1.5px solid #e2e8f0',
                      background: mode === 'practice' ? '#eff6ff' : '#ffffff',
                      textAlign: 'left',
                      cursor: 'pointer',
                      transition: 'all 0.14s ease',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13px', color: '#0b1f44' }}>Practice Mode</div>
                    <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '3px', lineHeight: 1.4 }}>
                      Jump any section, re-record & replay audio freely.
                    </div>
                  </button>
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '9px',
                  fontSize: '12.5px',
                  color: '#334155',
                  background: '#f8fafc',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={agreedRules}
                  onChange={(e) => setAgreedRules(e.target.checked)}
                  style={{ marginTop: '2px' }}
                />
                <span>
                  I have read the Cognizant Campus Hiring 2027 instructions and agree to complete the mandatory system & audio quality check.
                </span>
              </label>

              <button
                className="btn btn-primary"
                style={{ width: '100%', padding: '12px' }}
                disabled={!agreedRules}
                onClick={() => setStep('system_check')}
              >
                <span>Proceed to System & Audio Check</span>
                <ChevronRight size={17} />
              </button>

              <div style={{ fontSize: '11.5px', color: '#64748b', textAlign: 'center', lineHeight: 1.5 }}>
                Tech Support Reference: <strong>mettl-support@mercer.com</strong> | India: +91-8047189190
              </div>
            </div>
          </div>
        ) : (
          /* STEP 2: Mandatory Audio Quality Check & System Compatibility */
          <div className="card" style={{ maxWidth: '880px', margin: '0 auto', overflow: 'hidden' }}>
            <div
              style={{
                background: 'linear-gradient(135deg, #0b1f44 0%, #1248a8 100%)',
                color: '#ffffff',
                padding: '20px 26px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <MonitorCheck size={22} color="#00b4d8" />
                <div>
                  <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 700 }}>
                    Mandatory System Compatibility & Audio Quality Check
                  </h2>
                  <div style={{ fontSize: '12.5px', color: '#cbd5e1' }}>
                    Verify your webcam, speaker output, and microphone capture before clicking “Start Test”.
                  </div>
                </div>
              </div>
              <button
                className="btn btn-outline"
                style={{ background: 'transparent', color: '#ffffff', borderColor: 'rgba(255,255,255,0.3)' }}
                onClick={() => setStep('instructions')}
              >
                Back
              </button>
            </div>

            <div style={{ padding: '24px', display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: '24px' }}>
              {/* Webcam Preview */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ fontWeight: 700, fontSize: '14px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                  <Camera size={16} color="#1248a8" /> 1. Webcam Feed Check
                </div>
                <div
                  style={{
                    background: '#0f172a',
                    borderRadius: '10px',
                    aspectRatio: '4 / 3',
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    position: 'relative',
                    border: cameraOk ? '2px solid #16a34a' : '2px solid #475569',
                  }}
                >
                  {isPreparingDevices ? (
                    <div style={{ color: '#cbd5e1', textAlign: 'center', padding: '16px', fontSize: '13px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                      <Loader2 size={26} className="spin" color="#00b4d8" />
                      <div>Initializing camera & microphone...</div>
                    </div>
                  ) : cameraOk ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      muted
                      playsInline
                      style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
                    />
                  ) : (
                    <div style={{ color: '#94a3b8', textAlign: 'center', padding: '16px', fontSize: '13px' }}>
                      <Camera size={30} style={{ marginBottom: '8px', opacity: 0.7 }} />
                      <div>Webcam preview unavailable</div>
                      <div style={{ fontSize: '11.5px', marginTop: '4px' }}>
                        Simulated proctoring will be used if no camera is attached.
                      </div>
                    </div>
                  )}
                  <div
                    style={{
                      position: 'absolute',
                      bottom: '10px',
                      left: '10px',
                      background: 'rgba(15,23,42,0.78)',
                      color: '#ffffff',
                      fontSize: '11.5px',
                      padding: '4px 9px',
                      borderRadius: '999px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    <span
                      style={{
                        width: '7px',
                        height: '7px',
                        borderRadius: '50%',
                        background: cameraOk ? '#22c55e' : '#f59e0b',
                      }}
                    />
                    {cameraOk ? 'Camera Connected' : 'Camera Optional in Simulator'}
                  </div>
                </div>

                {/* Compatibility Checklist */}
                <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '12px', fontSize: '12.5px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Microphone Input</span>
                    <strong style={{ color: micOk ? '#15803d' : '#dc2626' }}>
                      {micOk ? 'Detected' : 'Pending / Denied'}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Live Speech Recognition (SpeechX Sim)</span>
                    <strong style={{ color: speechApiAvailable ? '#15803d' : '#d97706' }}>
                      {speechApiAvailable ? 'Supported (Chrome/Edge)' : 'Fallback Mode'}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Speaker / Audio Output</span>
                    <strong style={{ color: speakerTested ? '#15803d' : '#4e5d73' }}>
                      {speakerTested ? 'Verified' : 'Click Test Speaker'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Audio & Mic Quality Check */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {mediaError && (
                  <div
                    style={{
                      background: '#fffbeb',
                      border: '1px solid #fcd34d',
                      borderRadius: '8px',
                      padding: '10px 12px',
                      fontSize: '12.5px',
                      color: '#92400e',
                      display: 'flex',
                      gap: '8px',
                    }}
                  >
                    <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <span>{mediaError}</span>
                  </div>
                )}

                <div style={{ border: '1px solid #dbe2ea', borderRadius: '8px', padding: '14px 16px' }}>
                  <div style={{ fontWeight: 700, fontSize: '14px', marginBottom: '6px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '7px' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                      <Volume2 size={16} color="#1248a8" /> 2. Speaker Output & AI Neural Voice Selection
                    </span>
                    {voiceEngine && (
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 600,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          background: voiceEngine === 'neural' ? '#ecfdf5' : '#eff6ff',
                          color: voiceEngine === 'neural' ? '#15803d' : '#1248a8',
                        }}
                      >
                        {voiceEngine === 'neural' ? 'Neural Cloud Voice' : 'Browser Voice'}
                      </span>
                    )}
                  </div>
                  <p style={{ margin: '0 0 10px', fontSize: '12.5px', color: '#475569' }}>
                    Choose an AI voice for Repeat Sentences & Listening prompts, then click Test AI Voice.
                  </p>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    <select
                      className="mettl-input"
                      style={{ marginTop: 0, flex: 1, minWidth: '210px' }}
                      value={selectedVoice}
                      onChange={(e) => {
                        const v = e.target.value as NeuralVoiceId;
                        if (cancelVoiceTestRef.current) {
                          cancelVoiceTestRef.current();
                          cancelVoiceTestRef.current = null;
                        }
                        setSelectedVoice(v);
                        setPreferredNeuralVoice(v);
                        setVoiceStatus('loading');
                        const sampleText =
                          'Welcome to the Cognizant Campus Hiring Communication Assessment. Your audio output is working clearly.';
                        void preloadPrompt(sampleText, v).then((eng) => {
                          setVoiceEngine(eng);
                          setVoiceStatus('idle');
                        });
                      }}
                    >
                      {NEURAL_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <button
                      className={`btn ${voiceStatus === 'playing' ? 'btn-amber' : 'btn-outline'}`}
                      disabled={voiceStatus === 'loading'}
                      onClick={() => {
                        if (cancelVoiceTestRef.current) {
                          cancelVoiceTestRef.current();
                          cancelVoiceTestRef.current = null;
                          if (voiceStatus === 'playing') {
                            setVoiceStatus('idle');
                            return;
                          }
                        }
                        setVoiceStatus('loading');
                        cancelVoiceTestRef.current = speakPrompt(
                          'Welcome to the Cognizant Campus Hiring Communication Assessment. Your audio output is working clearly.',
                          {
                            voice: selectedVoice,
                            onLoading: () => setVoiceStatus('loading'),
                            onStart: (eng) => {
                              setVoiceEngine(eng);
                              setVoiceStatus('playing');
                            },
                            onEnd: () => {
                              setVoiceStatus('idle');
                              setSpeakerTested(true);
                            },
                            onError: () => setVoiceStatus('idle'),
                          }
                        );
                        setSpeakerTested(true);
                      }}
                    >
                      {voiceStatus === 'loading' ? (
                        <>
                          <Loader2 size={14} className="spin" /> Loading Voice...
                        </>
                      ) : voiceStatus === 'playing' ? (
                        <>
                          <span className="eq-bars" aria-hidden="true">
                            <span />
                            <span />
                            <span />
                            <span />
                          </span>
                          Stop Voice
                        </>
                      ) : (
                        <>
                          <Play size={14} /> Test AI Voice
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div style={{ border: '1px solid #dbe2ea', borderRadius: '8px', padding: '14px 16px' }}>
                  <div style={{ fontWeight: 700, fontSize: '14px', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '7px' }}>
                    <Mic size={16} color="#1248a8" /> 3. Mandatory Microphone Quality Check
                  </div>
                  <p style={{ margin: '0 0 10px', fontSize: '12.5px', color: '#4e5d73' }}>
                    Click <strong>Record Sample (5s)</strong> and read aloud:
                  </p>
                  <div
                    style={{
                      background: '#eff6ff',
                      borderLeft: '3px solid #1248a8',
                      padding: '10px 12px',
                      fontSize: '13.5px',
                      fontWeight: 600,
                      color: '#0b1f44',
                      marginBottom: '12px',
                      borderRadius: '0 6px 6px 0',
                    }}
                  >
                    “I am ready to begin the Cognizant Analyst Trainee communication assessment.”
                  </div>

                  {/* Live mic level bar */}
                  <div style={{ marginBottom: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11.5px', color: '#64748b', marginBottom: '4px' }}>
                      <span>Live Mic Input Level</span>
                      <span>{micLevel}%</span>
                    </div>
                    <div style={{ height: '8px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                      <div
                        style={{
                          height: '100%',
                          width: `${micLevel}%`,
                          background: micLevel > 15 ? '#16a34a' : '#94a3b8',
                          transition: 'width 0.08s linear',
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <button
                      className={`btn ${isTestingMic ? 'btn-danger recording-pulse' : 'btn-primary'}`}
                      disabled={!micOk || isTestingMic}
                      onClick={runSampleMicCheck}
                    >
                      {isTestingMic ? (
                        <>
                          <Square size={14} /> Recording 5s Sample...
                        </>
                      ) : (
                        <>
                          <Mic size={14} /> {micTested ? 'Re-test Microphone (5s)' : 'Record Sample (5s)'}
                        </>
                      )}
                    </button>

                    {!micOk && (
                      <button className="btn btn-outline" onClick={requestDevices}>
                        Retry Mic Permission
                      </button>
                    )}
                  </div>

                  {sampleTranscript && (
                    <div style={{ marginTop: '10px', fontSize: '12.5px', color: '#15803d', background: '#f0fdf4', padding: '8px 10px', borderRadius: '6px' }}>
                      <strong>Captured Speech:</strong> “{sampleTranscript}”
                    </div>
                  )}

                  {samplePlaybackUrl && (
                    <div style={{ marginTop: '10px' }}>
                      <div style={{ fontSize: '12px', color: '#4e5d73', marginBottom: '4px' }}>
                        Play back your recording to verify there is no static or echo:
                      </div>
                      <audio controls src={samplePlaybackUrl} style={{ width: '100%', height: '34px' }} />
                    </div>
                  )}
                </div>

                {!speechApiAvailable && (
                  <div style={{ fontSize: '12px', color: '#92400e', background: '#fffbeb', padding: '9px 12px', borderRadius: '6px', border: '1px solid #fde68a', display: 'flex', gap: '8px' }}>
                    <ShieldAlert size={16} style={{ flexShrink: 0 }} />
                    <span>
                      Tip: Open this page in <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong> for automatic Speech-to-Text pronunciation & fluency scoring (without needing manual transcript entry).
                    </span>
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '8px', borderTop: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12.5px', color: '#4e5d73', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Clock size={14} /> Mode: <strong>{mode === 'exam' ? 'Strict Exam (60m)' : 'Practice Mode'}</strong>
                  </div>
                  <button
                    className="btn btn-success"
                    style={{ padding: '11px 22px', fontSize: '14.5px' }}
                    disabled={isLaunching}
                    onClick={() => {
                      setIsLaunching(true);
                      window.setTimeout(() => handleLaunch(), 420);
                    }}
                  >
                    {isLaunching ? (
                      <>
                        <Loader2 size={17} className="spin" /> Preparing Shuffled Test...
                      </>
                    ) : (
                      <>
                        <span>Start Test</span>
                        <ChevronRight size={17} />
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
