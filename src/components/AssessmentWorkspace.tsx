import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Flag,
  Grid,
  Headphones,
  Loader2,
  Lock,
  PhoneCall,
  Play,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { ASSESSMENT_SECTIONS } from '../data/assessmentData';
import {
  AssessmentQuestion,
  AssessmentReport,
  CandidateProfile,
  McqResponse,
  ProctoringEvent,
  SectionId,
  SpokenResponse,
} from '../types/assessment';
import { generateAssessmentReport } from '../utils/scoringEngine';
import {
  formatMmSs,
  pickVoiceForSpeaker,
  preloadPrompt,
  speakPrompt,
} from '../utils/speechHelpers';
import { AudioRecorderHandle, AudioRecorderPanel } from './AudioRecorderPanel';
import { BrandHeader } from './BrandHeader';

interface AssessmentWorkspaceProps {
  candidate: CandidateProfile;
  questions: AssessmentQuestion[];
  mediaStream: MediaStream | null;
  onFinishAssessment: (report: AssessmentReport) => void;
}

export const AssessmentWorkspace: React.FC<AssessmentWorkspaceProps> = ({
  candidate,
  questions,
  mediaStream,
  onFinishAssessment,
}) => {
  const [activeSectionIdx, setActiveSectionIdx] = useState(0);
  const [questionIdxInSection, setQuestionIdxInSection] = useState(0);

  // Timers
  const totalExamSeconds = useMemo(
    () => ASSESSMENT_SECTIONS.reduce((acc, s) => acc + s.durationSeconds, 0),
    []
  );
  const [totalSecondsLeft, setTotalSecondsLeft] = useState(totalExamSeconds);
  const [sectionSecondsLeft, setSectionSecondsLeft] = useState(
    ASSESSMENT_SECTIONS[0].durationSeconds
  );

  // Responses
  const [spokenResponses, setSpokenResponses] = useState<Record<string, SpokenResponse>>({});
  const [mcqResponses, setMcqResponses] = useState<Record<string, McqResponse>>({});
  const [visitedIds, setVisitedIds] = useState<Record<string, boolean>>({});
  const [clipPlayedCounts, setClipPlayedCounts] = useState<Record<string, number>>({});
  const [loadingClipId, setLoadingClipId] = useState<string | null>(null);
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);

  // UI & Modals
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showInstructionsModal, setShowInstructionsModal] = useState(false);
  const [fontSizeLevel, setFontSizeLevel] = useState<'sm' | 'md' | 'lg'>('md');
  const [showSectionAdvanceWarning, setShowSectionAdvanceWarning] = useState<number | null>(null);
  const [proctoringEvents, setProctoringEvents] = useState<ProctoringEvent[]>([]);
  const [proctoringBanner, setProctoringBanner] = useState<string | null>(null);
  const [showPaletteMobile, setShowPaletteMobile] = useState(true);
  const [isSavingNav, setIsSavingNav] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const recorderRef = useRef<AudioRecorderHandle | null>(null);
  const cancelAudioRef = useRef<(() => void) | null>(null);
  const startTimeRef = useRef<number>(Date.now());
  const submittedRef = useRef(false);
  const clipStartedRef = useRef(false);

  // Latest-state refs so auto-submit timer never captures stale responses
  const spokenRef = useRef(spokenResponses);
  const mcqRef = useRef(mcqResponses);
  const proctoringRef = useRef(proctoringEvents);
  useEffect(() => {
    spokenRef.current = spokenResponses;
  }, [spokenResponses]);
  useEffect(() => {
    mcqRef.current = mcqResponses;
  }, [mcqResponses]);
  useEffect(() => {
    proctoringRef.current = proctoringEvents;
  }, [proctoringEvents]);

  const activeSection = ASSESSMENT_SECTIONS[activeSectionIdx];

  const sectionQuestions = useMemo(
    () => questions.filter((q) => q.sectionId === activeSection.id),
    [questions, activeSection.id]
  );

  const currentQuestion = sectionQuestions[questionIdxInSection];

  // Attach webcam stream to proctoring mini-feed
  useEffect(() => {
    if (videoRef.current && mediaStream && mediaStream.getVideoTracks().length > 0) {
      videoRef.current.srcObject = mediaStream;
    }
  }, [mediaStream]);

  // Mark current question as visited & pre-warm listening clip audio
  useEffect(() => {
    if (!currentQuestion) return;
    if (currentQuestion.kind === 'listening_mcq') {
      void preloadPrompt(
        currentQuestion.clipText,
        pickVoiceForSpeaker(currentQuestion.clipSpeakerLabel),
        0.95
      );
    }
    setVisitedIds((prev) => (prev[currentQuestion.id] ? prev : { ...prev, [currentQuestion.id]: true }));
    if (currentQuestion.kind === 'grammar_mcq' || currentQuestion.kind === 'listening_mcq') {
      setMcqResponses((prev) => {
        if (prev[currentQuestion.id]?.visited) return prev;
        return {
          ...prev,
          [currentQuestion.id]: {
            questionId: currentQuestion.id,
            selectedIndex: prev[currentQuestion.id]?.selectedIndex ?? null,
            markedForReview: prev[currentQuestion.id]?.markedForReview ?? false,
            visited: true,
          },
        };
      });
    }
  }, [currentQuestion]);

  // Stop any playing listening audio when navigating to a different clip or section
  useEffect(() => {
    if (
      playingClipId &&
      (!currentQuestion ||
        currentQuestion.kind !== 'listening_mcq' ||
        currentQuestion.clipId !== playingClipId)
    ) {
      if (cancelAudioRef.current) {
        cancelAudioRef.current();
        cancelAudioRef.current = null;
      }
      setPlayingClipId(null);
      setLoadingClipId(null);
    }
  }, [currentQuestion, playingClipId]);

  useEffect(() => {
    return () => {
      if (cancelAudioRef.current) {
        cancelAudioRef.current();
        cancelAudioRef.current = null;
      }
    };
  }, [activeSectionIdx]);

  // Pure global + section countdown timers (React StrictMode safe)
  useEffect(() => {
    if (isGeneratingReport) return;
    const timer = window.setInterval(() => {
      setTotalSecondsLeft((prev) => Math.max(0, prev - 1));
      setSectionSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [isGeneratingReport]);

  // Handle global or section timer expiry cleanly outside state updaters
  useEffect(() => {
    if (submittedRef.current) return;
    if (totalSecondsLeft === 0) {
      void submitFinalAssessment();
      return;
    }
    if (sectionSecondsLeft === 0) {
      if (activeSectionIdx < ASSESSMENT_SECTIONS.length - 1) {
        const nextIdx = activeSectionIdx + 1;
        void (async () => {
          await flushPendingRecording();
          switchToSection(nextIdx);
        })();
      } else {
        void submitFinalAssessment();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalSecondsLeft, sectionSecondsLeft, activeSectionIdx]);

  // Proctoring Guard: Block F5/Ctrl+R and monitor tab switch
  useEffect(() => {
    const logProctoring = (type: ProctoringEvent['type'], message: string) => {
      setProctoringEvents((prev) => [
        ...prev,
        { id: `evt-${Date.now()}-${Math.random()}`, timestamp: Date.now(), type, message },
      ]);
      setProctoringBanner(message);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const isRefresh =
        e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r');
      if (isRefresh) {
        e.preventDefault();
        logProctoring(
          'refresh_blocked',
          'F5 / Refresh blocked! In the real Mercer Secure Browser (MSB), refreshing auto-submits and terminates your test.'
        );
      }
    };

    const handleVisibility = () => {
      if (document.hidden && candidate.mode === 'exam') {
        logProctoring(
          'tab_switch',
          'Tab or screen switch detected! Switching screens during the Cognizant test is flagged as malpractice.'
        );
      }
    };

    const handleFullscreenChange = () => {
      if (!document.fullscreenElement && candidate.mode === 'exam') {
        logProctoring(
          'fullscreen_exit',
          'Fullscreen mode exited! In the real MSB exam, keep the assessment fullscreen throughout.'
        );
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('visibilitychange', handleVisibility);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('visibilitychange', handleVisibility);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [candidate.mode]);

  const submitFinalAssessment = async () => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setShowSummaryModal(false);
    setIsGeneratingReport(true);
    await flushPendingRecording();
    if (cancelAudioRef.current) {
      cancelAudioRef.current();
    }
    if (document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    const elapsed = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
    const report = generateAssessmentReport({
      candidate,
      questions,
      durationUsedSeconds: elapsed,
      spokenResponses: spokenRef.current,
      mcqResponses: mcqRef.current,
      proctoringEvents: proctoringRef.current,
    });
    window.setTimeout(() => {
      onFinishAssessment(report);
    }, 650);
  };

  const getSectionStats = (secId: SectionId) => {
    const qs = questions.filter((q) => q.sectionId === secId);
    let answered = 0;
    let marked = 0;
    for (const q of qs) {
      if (q.kind === 'grammar_mcq' || q.kind === 'listening_mcq') {
        const resp = mcqResponses[q.id];
        if (resp?.selectedIndex !== null && resp?.selectedIndex !== undefined) answered++;
        if (resp?.markedForReview) marked++;
      } else {
        if (spokenResponses[q.id]) answered++;
      }
    }
    return {
      total: qs.length,
      answered,
      pending: qs.length - answered,
      marked,
    };
  };

  const handleSectionSelect = async (targetIdx: number) => {
    if (targetIdx === activeSectionIdx || isSavingNav) return;
    await flushPendingRecording();
    if (candidate.mode === 'exam') {
      if (targetIdx < activeSectionIdx) {
        setProctoringBanner('Exam Mode: Backward navigation to completed sections is locked.');
        return;
      }
      setShowSectionAdvanceWarning(targetIdx);
      return;
    }
    switchToSection(targetIdx);
  };

  const switchToSection = (targetIdx: number) => {
    if (cancelAudioRef.current) {
      cancelAudioRef.current();
      setPlayingClipId(null);
    }
    setActiveSectionIdx(targetIdx);
    setQuestionIdxInSection(0);
    setSectionSecondsLeft(ASSESSMENT_SECTIONS[targetIdx].durationSeconds);
    setShowSectionAdvanceWarning(null);
  };

  const handleSelectMcqOption = (questionId: string, optionIdx: number) => {
    setMcqResponses((prev) => ({
      ...prev,
      [questionId]: {
        questionId,
        selectedIndex: optionIdx,
        markedForReview: prev[questionId]?.markedForReview ?? false,
        visited: true,
      },
    }));
  };

  const handleClearMcq = () => {
    if (!currentQuestion) return;
    setMcqResponses((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        questionId: currentQuestion.id,
        selectedIndex: null,
        markedForReview: prev[currentQuestion.id]?.markedForReview ?? false,
        visited: true,
      },
    }));
  };

  const handleToggleReview = () => {
    if (!currentQuestion) return;
    setMcqResponses((prev) => ({
      ...prev,
      [currentQuestion.id]: {
        questionId: currentQuestion.id,
        selectedIndex: prev[currentQuestion.id]?.selectedIndex ?? null,
        markedForReview: !(prev[currentQuestion.id]?.markedForReview ?? false),
        visited: true,
      },
    }));
  };

  const handlePlayListeningClip = (
    clipId: string,
    clipText: string,
    speakerLabel?: string
  ) => {
    const count = clipPlayedCounts[clipId] ?? 0;
    if (candidate.mode === 'exam' && count >= 1) return;

    if (cancelAudioRef.current) cancelAudioRef.current();
    clipStartedRef.current = false;
    setLoadingClipId(clipId);
    setPlayingClipId(null);

    cancelAudioRef.current = speakPrompt(clipText, {
      rate: 0.95,
      voice: pickVoiceForSpeaker(speakerLabel),
      onLoading: () => {
        setLoadingClipId(clipId);
        setPlayingClipId(null);
      },
      onStart: () => {
        clipStartedRef.current = true;
        setClipPlayedCounts((prev) => ({ ...prev, [clipId]: (prev[clipId] ?? 0) + 1 }));
        setLoadingClipId(null);
        setPlayingClipId(clipId);
      },
      onEnd: () => {
        setLoadingClipId(null);
        setPlayingClipId(null);
      },
      onError: () => {
        setLoadingClipId(null);
        setPlayingClipId(null);
        if (!clipStartedRef.current) {
          setProctoringBanner('Audio playback could not start — please check your sound device and click Play again.');
        }
      },
    });
  };

  const flushPendingRecording = async () => {
    if (!recorderRef.current || isSavingNav) return;
    setIsSavingNav(true);
    try {
      const flushed = await recorderRef.current.flushActiveRecording();
      if (flushed) {
        const nextSpoken = { ...spokenRef.current, [flushed.questionId]: flushed };
        spokenRef.current = nextSpoken;
        setSpokenResponses(nextSpoken);
      }
    } finally {
      setIsSavingNav(false);
    }
  };

  const handleNext = async () => {
    if (isSavingNav) return;
    await flushPendingRecording();
    if (questionIdxInSection < sectionQuestions.length - 1) {
      setQuestionIdxInSection((i) => i + 1);
    } else if (activeSectionIdx < ASSESSMENT_SECTIONS.length - 1) {
      const nextIdx = activeSectionIdx + 1;
      if (candidate.mode === 'exam') {
        setShowSectionAdvanceWarning(nextIdx);
      } else {
        switchToSection(nextIdx);
      }
    } else {
      setShowSummaryModal(true);
    }
  };

  const handlePrev = async () => {
    if (isSavingNav || questionIdxInSection === 0) return;
    await flushPendingRecording();
    setQuestionIdxInSection((i) => i - 1);
  };

  const handlePaletteJump = async (idx: number) => {
    if (isSavingNav || idx === questionIdxInSection) return;
    await flushPendingRecording();
    setQuestionIdxInSection(idx);
  };

  const handleOpenFinishSummary = async () => {
    if (isSavingNav) return;
    await flushPendingRecording();
    setShowSummaryModal(true);
  };

  const isQuestionAnswered = (qId: string) => {
    const q = questions.find((item) => item.id === qId);
    if (!q) return false;
    if (q.kind === 'grammar_mcq' || q.kind === 'listening_mcq') {
      const r = mcqResponses[qId];
      return r?.selectedIndex !== null && r?.selectedIndex !== undefined;
    }
    return Boolean(spokenResponses[qId]);
  };

  const isQuestionMarked = (qId: string) => Boolean(mcqResponses[qId]?.markedForReview);
  const isQuestionVisited = (qId: string) => Boolean(visitedIds[qId] || mcqResponses[qId]?.visited);

  const hasCamera = Boolean(mediaStream && mediaStream.getVideoTracks().length > 0);

  return (
    <div className="exam-shell">
      {/* Top Mercer Mettl Header */}
      <BrandHeader
        rightSlot={
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              className="btn btn-outline"
              style={{ padding: '6px 11px', fontSize: '12.5px' }}
              onClick={() => setShowSupportModal(true)}
            >
              <PhoneCall size={14} color="#1248a8" /> Tech Support
            </button>

            <div
              className="mono"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: totalSecondsLeft < 300 ? '#fee2e2' : '#eff6ff',
                color: totalSecondsLeft < 300 ? '#dc2626' : '#0b1f44',
                border: `1px solid ${totalSecondsLeft < 300 ? '#fca5a5' : '#bfdbfe'}`,
                padding: '6px 12px',
                borderRadius: '6px',
                fontWeight: 700,
                fontSize: '13.5px',
              }}
              title="Total Assessment Time Remaining"
            >
              <Clock size={15} />
              <span>Total: {formatMmSs(totalSecondsLeft)}</span>
            </div>

            <button
              className="btn btn-danger"
              style={{ padding: '7px 14px' }}
              disabled={isSavingNav}
              onClick={() => void handleOpenFinishSummary()}
            >
              Finish Test
            </button>
          </div>
        }
      />

      {/* Section Switcher & Section Timer Bar */}
      <div className="exam-subheader">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <label style={{ fontSize: '13px', fontWeight: 600, color: '#334155', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span>Section:</span>
            <select
              value={activeSectionIdx}
              onChange={(e) => handleSectionSelect(Number(e.target.value))}
              style={{
                padding: '7px 12px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontWeight: 600,
                fontSize: '13.5px',
                color: '#0b1f44',
                fontFamily: 'inherit',
                cursor: 'pointer',
              }}
            >
              {ASSESSMENT_SECTIONS.map((sec, idx) => {
                const stats = getSectionStats(sec.id);
                const locked = candidate.mode === 'exam' && idx < activeSectionIdx;
                return (
                  <option key={sec.id} value={idx} disabled={locked}>
                    {sec.name} ({stats.answered}/{stats.total} completed){locked ? ' [Locked]' : ''}
                  </option>
                );
              })}
            </select>
          </label>

          <span
            style={{
              fontSize: '12px',
              padding: '4px 10px',
              borderRadius: '999px',
              background: candidate.mode === 'exam' ? '#fef2f2' : '#f0fdf4',
              color: candidate.mode === 'exam' ? '#b91c1c' : '#15803d',
              fontWeight: 600,
              border: `1px solid ${candidate.mode === 'exam' ? '#fecaca' : '#bbf7d0'}`,
            }}
          >
            {candidate.mode === 'exam' ? 'Strict Exam Mode' : 'Practice Mode (Free Navigation)'}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', border: '1px solid #cbd5e1', borderRadius: '6px', overflow: 'hidden', background: '#ffffff' }}>
            {(['sm', 'md', 'lg'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontSizeLevel(sz)}
                style={{
                  border: 'none',
                  background: fontSizeLevel === sz ? '#1248a8' : 'transparent',
                  color: fontSizeLevel === sz ? '#ffffff' : '#334155',
                  padding: '5px 8px',
                  fontSize: '12px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
                title="Adjust Question Font Size"
              >
                {sz === 'sm' ? 'A-' : sz === 'md' ? 'A' : 'A+'}
              </button>
            ))}
          </div>

          <button
            className="btn btn-outline"
            style={{ padding: '5px 10px', fontSize: '12.5px' }}
            onClick={() => setShowInstructionsModal(true)}
          >
            <FileText size={14} color="#1248a8" /> Instructions
          </button>

          <div
            className="mono"
            style={{
              fontSize: '13px',
              fontWeight: 700,
              color: sectionSecondsLeft < 120 ? '#dc2626' : '#1248a8',
              background: '#ffffff',
              border: '1px solid #cbd5e1',
              padding: '5px 11px',
              borderRadius: '6px',
            }}
          >
            Section Time: {formatMmSs(sectionSecondsLeft)}
          </div>

          <button
            className="btn btn-outline"
            style={{ padding: '5px 10px', fontSize: '12.5px' }}
            onClick={() => setShowPaletteMobile((v) => !v)}
          >
            <Grid size={14} /> {showPaletteMobile ? 'Hide Palette' : 'Show Palette'}
          </button>
        </div>
      </div>

      {/* Proctoring Alert Banner */}
      {proctoringBanner && (
        <div
          style={{
            background: '#fef2f2',
            borderBottom: '1px solid #fecaca',
            color: '#991b1b',
            padding: '10px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '13px',
            fontWeight: 600,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShieldAlert size={17} color="#dc2626" />
            <span>{proctoringBanner}</span>
          </div>
          <button
            onClick={() => setProctoringBanner(null)}
            style={{
              background: 'transparent',
              border: '1px solid #fca5a5',
              borderRadius: '4px',
              padding: '3px 8px',
              color: '#991b1b',
              cursor: 'pointer',
              fontSize: '12px',
            }}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Content + Right Palette */}
      <div className="exam-body" style={{ gridTemplateColumns: showPaletteMobile ? '1fr 290px' : '1fr' }}>
        {/* Left: Question Stage */}
        <section className="card question-stage">
          <div className="question-header-bar">
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#1248a8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {activeSection.name}
              </div>
              <h2 style={{ margin: '2px 0 0', fontSize: '16.5px', fontWeight: 700, color: '#0f172a' }}>
                Question {questionIdxInSection + 1} of {sectionQuestions.length} — {currentQuestion.title}
              </h2>
            </div>

            {(currentQuestion.kind === 'grammar_mcq' || currentQuestion.kind === 'listening_mcq') && (
              <button
                className={`btn ${isQuestionMarked(currentQuestion.id) ? 'btn-amber' : 'btn-outline'}`}
                style={{ padding: '6px 12px', fontSize: '12.5px' }}
                onClick={handleToggleReview}
              >
                <Bookmark size={14} />
                {isQuestionMarked(currentQuestion.id) ? 'Marked for Review' : 'Mark for Review'}
              </button>
            )}
          </div>

          {/* Section Progress Indicator */}
          <div style={{ height: '3.5px', background: '#e2e8f0', width: '100%' }}>
            <div
              style={{
                height: '100%',
                width: `${Math.round(((questionIdxInSection + 1) / Math.max(1, sectionQuestions.length)) * 100)}%`,
                background: 'linear-gradient(90deg, #1248a8 0%, #00b4d8 100%)',
                transition: 'width 0.25s ease',
              }}
            />
          </div>

          <div
            className="question-content"
            style={{
              fontSize: fontSizeLevel === 'sm' ? '13.5px' : fontSizeLevel === 'lg' ? '17px' : '15px',
            }}
          >
            <p style={{ margin: '0 0 18px', fontSize: '14px', color: '#4e5d73', fontWeight: 500 }}>
              {currentQuestion.instruction}
            </p>

            {/* Spoken Questions */}
            {(currentQuestion.kind === 'read_aloud' ||
              currentQuestion.kind === 'repeat_sentence' ||
              currentQuestion.kind === 'open_speaking') && (
              <AudioRecorderPanel
                ref={recorderRef}
                key={currentQuestion.id}
                question={currentQuestion}
                mode={candidate.mode}
                mediaStream={mediaStream}
                existingResponse={spokenResponses[currentQuestion.id]}
                onSaveResponse={(resp) => {
                  const nextSpoken = { ...spokenRef.current, [resp.questionId]: resp };
                  spokenRef.current = nextSpoken;
                  setSpokenResponses(nextSpoken);
                }}
              />
            )}

            {/* Grammar MCQs */}
            {currentQuestion.kind === 'grammar_mcq' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'inline-flex', alignSelf: 'flex-start', fontSize: '12px', fontWeight: 700, background: '#e0f2fe', color: '#0369a1', padding: '4px 10px', borderRadius: '999px' }}>
                  {currentQuestion.category}
                </div>

                {currentQuestion.passage && (
                  <div
                    style={{
                      background: '#f8fafc',
                      border: '1px solid #cbd5e1',
                      borderLeft: '4px solid #1b365d',
                      borderRadius: '8px',
                      padding: '16px 18px',
                      fontSize: '14.5px',
                      lineHeight: 1.65,
                      color: '#1e293b',
                    }}
                  >
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#4e5d73', textTransform: 'uppercase', marginBottom: '6px' }}>
                      Reading Passage
                    </div>
                    {currentQuestion.passage}
                  </div>
                )}

                <div
                  style={{
                    fontSize: '16px',
                    fontWeight: 600,
                    lineHeight: 1.6,
                    color: '#0f172a',
                    whiteSpace: 'pre-line',
                    background: '#ffffff',
                    padding: '14px 16px',
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                  }}
                >
                  {currentQuestion.questionText}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {currentQuestion.options.map((opt, idx) => {
                    const selected = mcqResponses[currentQuestion.id]?.selectedIndex === idx;
                    const letter = String.fromCharCode(65 + idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`mcq-option ${selected ? 'selected' : ''}`}
                        onClick={() => handleSelectMcqOption(currentQuestion.id, idx)}
                      >
                        <span className="mcq-letter-badge">{letter}</span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Listening Comprehension MCQs */}
            {currentQuestion.kind === 'listening_mcq' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {(() => {
                  const playsUsed = clipPlayedCounts[currentQuestion.clipId] ?? 0;
                  const isLoadingThis = loadingClipId === currentQuestion.clipId;
                  const isPlayingThis = playingClipId === currentQuestion.clipId;
                  const lockedOut =
                    candidate.mode === 'exam' &&
                    playsUsed >= 1 &&
                    !isPlayingThis &&
                    !isLoadingThis;

                  return (
                    <div
                      style={{
                        background: 'linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%)',
                        border: '1px solid #bfdbfe',
                        borderRadius: '10px',
                        padding: '16px 18px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div
                          style={{
                            width: '42px',
                            height: '42px',
                            borderRadius: '10px',
                            background: '#1248a8',
                            color: '#ffffff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Headphones size={20} />
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '14.5px', color: '#0b1f44' }}>
                            {currentQuestion.clipTitle}
                          </div>
                          <div style={{ fontSize: '12.5px', color: '#4e5d73' }}>
                            Speaker: {currentQuestion.clipSpeakerLabel} •{' '}
                            {candidate.mode === 'exam'
                              ? 'Plays remaining: ' + Math.max(0, 1 - playsUsed) + ' of 1'
                              : `Practice Mode (${playsUsed} plays used)`}
                          </div>
                        </div>
                      </div>

                      <button
                        className={`btn ${isPlayingThis || isLoadingThis ? 'btn-amber' : 'btn-primary'}`}
                        disabled={lockedOut || isPlayingThis || isLoadingThis}
                        onClick={() =>
                          handlePlayListeningClip(
                            currentQuestion.clipId,
                            currentQuestion.clipText,
                            currentQuestion.clipSpeakerLabel
                          )
                        }
                      >
                        {isLoadingThis ? (
                          <>
                            <Loader2 size={15} className="spin" /> Loading Clip...
                          </>
                        ) : isPlayingThis ? (
                          <>
                            <span className="eq-bars" aria-hidden="true">
                              <span />
                              <span />
                              <span />
                              <span />
                            </span>
                            Playing Audio Clip...
                          </>
                        ) : lockedOut ? (
                          <>
                            <Lock size={15} /> Played (1/1) — Disabled
                          </>
                        ) : playsUsed > 0 ? (
                          <>
                            <RotateCcw size={15} /> Replay Audio Clip
                          </>
                        ) : (
                          <>
                            <Play size={15} /> Play Audio Clip
                          </>
                        )}
                      </button>
                    </div>
                  );
                })()}

                <div style={{ fontSize: '16px', fontWeight: 600, color: '#0f172a', lineHeight: 1.55 }}>
                  {currentQuestion.questionText}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {currentQuestion.options.map((opt, idx) => {
                    const selected = mcqResponses[currentQuestion.id]?.selectedIndex === idx;
                    const letter = String.fromCharCode(65 + idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`mcq-option ${selected ? 'selected' : ''}`}
                        onClick={() => handleSelectMcqOption(currentQuestion.id, idx)}
                      >
                        <span className="mcq-letter-badge">{letter}</span>
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Question Footer Navigation */}
          <div className="question-footer-bar">
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button
                className="btn btn-outline"
                disabled={questionIdxInSection === 0 || isSavingNav}
                onClick={() => void handlePrev()}
              >
                <ChevronLeft size={16} /> Previous
              </button>

              {(currentQuestion.kind === 'grammar_mcq' || currentQuestion.kind === 'listening_mcq') && (
                <button
                  className="btn btn-outline"
                  disabled={mcqResponses[currentQuestion.id]?.selectedIndex == null}
                  onClick={handleClearMcq}
                >
                  Clear Response
                </button>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <button
                className="btn btn-primary"
                disabled={isSavingNav}
                onClick={() => void handleNext()}
              >
                {isSavingNav ? (
                  <>
                    <Loader2 size={16} className="spin" /> Saving Recording...
                  </>
                ) : questionIdxInSection < sectionQuestions.length - 1 ? (
                  <>
                    Save & Next <ChevronRight size={16} />
                  </>
                ) : activeSectionIdx < ASSESSMENT_SECTIONS.length - 1 ? (
                  <>
                    Proceed to Next Section <ChevronRight size={16} />
                  </>
                ) : (
                  <>Review & Finish Test</>
                )}
              </button>
            </div>
          </div>
        </section>

        {/* Right Sidebar: Webcam Proctoring + Question Palette */}
        {showPaletteMobile && (
          <aside style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Webcam Proctoring Widget */}
            <div className="card" style={{ padding: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                <span style={{ fontSize: '12px', fontWeight: 700, color: '#0b1f44', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Camera size={14} color="#1248a8" /> Live Proctoring
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    fontWeight: 600,
                    color: proctoringEvents.length > 0 ? '#dc2626' : '#15803d',
                    background: proctoringEvents.length > 0 ? '#fee2e2' : '#dcfce7',
                    padding: '2px 7px',
                    borderRadius: '999px',
                  }}
                >
                  {proctoringEvents.length} Warning{proctoringEvents.length === 1 ? '' : 's'}
                </span>
              </div>

              <div
                style={{
                  background: '#0f172a',
                  borderRadius: '8px',
                  height: '132px',
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  position: 'relative',
                }}
              >
                {hasCamera ? (
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
                  />
                ) : (
                  <div style={{ color: '#94a3b8', fontSize: '11.5px', textAlign: 'center', padding: '10px' }}>
                    <Camera size={22} style={{ opacity: 0.7, marginBottom: '4px' }} />
                    <div>Simulated Proctoring Active</div>
                  </div>
                )}
                <div
                  style={{
                    position: 'absolute',
                    top: '7px',
                    left: '7px',
                    background: 'rgba(15,23,42,0.75)',
                    color: '#ffffff',
                    fontSize: '10.5px',
                    padding: '2px 7px',
                    borderRadius: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                >
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#22c55e' }} />
                  REC
                </div>
              </div>
              <div style={{ fontSize: '11px', color: '#64748b', marginTop: '7px', lineHeight: 1.4 }}>
                Candidate: <strong>{candidate.name}</strong> ({candidate.supersetId})
              </div>
            </div>

            {/* Question Palette */}
            <div className="card" style={{ padding: '14px' }}>
              <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#172334', marginBottom: '10px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span>Question Palette</span>
                <span style={{ fontSize: '12px', color: '#4e5d73', fontWeight: 600 }}>
                  {getSectionStats(activeSection.id).answered}/{sectionQuestions.length}
                </span>
              </div>

              <div className="palette-grid">
                {sectionQuestions.map((q, idx) => {
                  const answered = isQuestionAnswered(q.id);
                  const marked = isQuestionMarked(q.id);
                  const visited = isQuestionVisited(q.id);
                  const current = idx === questionIdxInSection;

                  let cls = 'palette-btn';
                  if (answered && marked) cls += ' answered-marked';
                  else if (marked) cls += ' review';
                  else if (answered) cls += ' answered';
                  else if (visited) cls += ' not-answered';
                  if (current) cls += ' current';

                  return (
                    <button
                      key={q.id}
                      className={cls}
                      disabled={isSavingNav}
                      onClick={() => void handlePaletteJump(idx)}
                      title={`Question ${idx + 1}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              {/* Mettl 5-State Legend */}
              <div
                style={{
                  marginTop: '14px',
                  paddingTop: '12px',
                  borderTop: '1px solid #e2e8f0',
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '7px',
                  fontSize: '11.5px',
                  color: '#4e5d73',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#16a34a' }} />
                  Answered
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#fee2e2', border: '1px solid #fca5a5' }} />
                  Not Answered
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#7c3aed' }} />
                  Marked Review
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: '#ffffff', border: '1px solid #cbd5e1' }} />
                  Not Visited
                </div>
              </div>
            </div>

            {/* Section Rules Card */}
            <div className="card" style={{ padding: '14px', fontSize: '12px', color: '#4e5d73', lineHeight: 1.5 }}>
              <div style={{ fontWeight: 700, color: '#0b1f44', marginBottom: '6px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Flag size={13} /> Section Guidelines
              </div>
              <ul style={{ margin: 0, paddingLeft: '16px' }}>
                {activeSection.rules.map((r, idx) => (
                  <li key={idx} style={{ marginBottom: '4px' }}>
                    {r}
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        )}
      </div>

      {/* Finish Test Summary Modal (Official Mettl Step from PDF) */}
      {showSummaryModal && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <div style={{ background: '#0b1f44', color: '#ffffff', padding: '16px 22px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700 }}>
                Assessment Submission Summary — Review Before Final Submit
              </h3>
            </div>
            <div style={{ padding: '20px 22px', overflowY: 'auto' }}>
              <p style={{ margin: '0 0 14px', fontSize: '13.5px', color: '#4e5d73' }}>
                Please review the completed and pending questions across all 4 sections before confirming final submission.
              </p>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px', border: '1px solid #dbe2ea' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #dbe2ea', textAlign: 'left' }}>
                    <th style={{ padding: '10px 12px' }}>Section</th>
                    <th style={{ padding: '10px 12px', textAlign: 'center' }}>Completed</th>
                    <th style={{ padding: '10px 12px', textAlign: 'center' }}>Pending</th>
                    <th style={{ padding: '10px 12px', textAlign: 'center' }}>Marked</th>
                  </tr>
                </thead>
                <tbody>
                  {ASSESSMENT_SECTIONS.map((sec, idx) => {
                    const stats = getSectionStats(sec.id);
                    return (
                      <tr key={sec.id} style={{ borderBottom: '1px solid #eef2f6' }}>
                        <td style={{ padding: '10px 12px', fontWeight: 600, color: '#0b1f44' }}>
                          {sec.shortName}
                          {candidate.mode === 'practice' && (
                            <button
                              style={{
                                marginLeft: '8px',
                                fontSize: '11.5px',
                                color: '#1248a8',
                                background: 'none',
                                border: 'none',
                                textDecoration: 'underline',
                                cursor: 'pointer',
                              }}
                              onClick={() => {
                                setShowSummaryModal(false);
                                switchToSection(idx);
                              }}
                            >
                              Go
                            </button>
                          )}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', color: '#15803d', fontWeight: 700 }}>
                          {stats.answered}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', color: stats.pending > 0 ? '#dc2626' : '#64748b', fontWeight: 700 }}>
                          {stats.pending}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', color: '#d97706', fontWeight: 600 }}>
                          {stats.marked}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {ASSESSMENT_SECTIONS.some((s) => getSectionStats(s.id).pending > 0) && (
                <div
                  style={{
                    marginTop: '14px',
                    background: '#fffbeb',
                    border: '1px solid #fcd34d',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    fontSize: '12.5px',
                    color: '#92400e',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <AlertTriangle size={16} />
                  <span>You still have pending questions. You can return to the test or submit now to generate your performance report.</span>
                </div>
              )}
            </div>

            <div style={{ padding: '14px 22px', borderTop: '1px solid #dbe2ea', display: 'flex', justifyContent: 'flex-end', gap: '10px', background: '#f8fafc' }}>
              <button className="btn btn-outline" onClick={() => setShowSummaryModal(false)}>
                Return to Assessment
              </button>
              <button className="btn btn-success" onClick={submitFinalAssessment}>
                <CheckCircle2 size={16} /> Yes, Submit & Generate Report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Section Advance Confirmation Modal in Exam Mode */}
      {showSectionAdvanceWarning !== null && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: '480px' }}>
            <div style={{ background: '#0b1f44', color: '#ffffff', padding: '15px 20px' }}>
              <h3 style={{ margin: 0, fontSize: '16px' }}>Move to Next Section?</h3>
            </div>
            <div style={{ padding: '18px 20px', fontSize: '13.5px', color: '#334155', lineHeight: 1.55 }}>
              You are about to move to <strong>{ASSESSMENT_SECTIONS[showSectionAdvanceWarning].name}</strong>.
              <br />
              <br />
              In <strong>Strict Exam Mode</strong>, once you leave <strong>{activeSection.shortName}</strong>, you cannot return to modify answers in this section.
            </div>
            <div style={{ padding: '12px 20px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: '10px', background: '#f8fafc' }}>
              <button className="btn btn-outline" onClick={() => setShowSectionAdvanceWarning(null)}>
                Stay in Current Section
              </button>
              <button className="btn btn-primary" onClick={() => switchToSection(showSectionAdvanceWarning)}>
                Proceed to {ASSESSMENT_SECTIONS[showSectionAdvanceWarning].shortName}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tech Support Reference Modal */}
      {showSupportModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: '460px' }}>
            <div style={{ background: '#0b1f44', color: '#ffffff', padding: '15px 20px' }}>
              <h3 style={{ margin: 0, fontSize: '16px' }}>Official Cognizant / Mercer Mettl Support</h3>
            </div>
            <div style={{ padding: '18px 20px', fontSize: '13.5px', color: '#334155', lineHeight: 1.65 }}>
              <p style={{ marginTop: 0 }}>
                Save these contacts for your actual test tomorrow (mention <strong>Cognizant Campus Hiring Drive</strong>):
              </p>
              <ul style={{ paddingLeft: '18px', margin: 0 }}>
                <li><strong>India Support:</strong> +91-8047189190</li>
                <li><strong>High Priority Support:</strong> +91-8047190902</li>
                <li><strong>US Support:</strong> 18002656038</li>
                <li><strong>Email:</strong> mettl-support@mercer.com</li>
              </ul>
            </div>
            <div style={{ padding: '12px 20px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', background: '#f8fafc' }}>
              <button className="btn btn-primary" onClick={() => setShowSupportModal(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Assessment Instructions Modal */}
      {showInstructionsModal && (
        <div className="modal-backdrop">
          <div className="modal-card" style={{ maxWidth: '580px' }}>
            <div style={{ background: '#0b1f44', color: '#ffffff', padding: '15px 20px' }}>
              <h3 style={{ margin: 0, fontSize: '16px' }}>Cognizant Communication Assessment — Official Guidelines</h3>
            </div>
            <div style={{ padding: '18px 20px', fontSize: '13.5px', color: '#334155', lineHeight: 1.6, overflowY: 'auto' }}>
              <ul style={{ paddingLeft: '18px', margin: 0 }}>
                <li><strong>Do NOT press F5 or Refresh</strong> — it triggers auto-submission on Mercer Secure Browser (MSB).</li>
                <li><strong>Listening Audio Clips & Repeat Sentences</strong> can be played only ONCE in Exam Mode.</li>
                <li>Each section is strictly time-bound and auto-advances when the section clock reaches 00:00.</li>
                <li>Do not switch screens, exit fullscreen, cover your webcam, or use external devices.</li>
                <li>Click <strong>Finish Test</strong> only after reviewing your Completed vs Pending section summary.</li>
              </ul>
            </div>
            <div style={{ padding: '12px 20px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', background: '#f8fafc' }}>
              <button className="btn btn-primary" onClick={() => setShowInstructionsModal(false)}>
                Return to Assessment
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Generating Report Loading Overlay */}
      {isGeneratingReport && (
        <div className="modal-backdrop">
          <div className="modal-card fade-in" style={{ maxWidth: '420px', padding: '28px 24px', alignItems: 'center', textAlign: 'center', gap: '14px' }}>
            <Loader2 size={36} className="spin" color="#1248a8" />
            <div>
              <h3 style={{ margin: '0 0 6px', fontSize: '17px', fontWeight: 700, color: '#0b1f44' }}>
                Evaluating Communication Responses...
              </h3>
              <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.5 }}>
                Computing Pronunciation Accuracy, Speaking Fluency (WPM & Fillers), CEFR Level, and GSE Score.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
