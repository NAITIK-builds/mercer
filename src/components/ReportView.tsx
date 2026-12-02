import React, { useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Mic,
  Printer,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
  Volume2,
  XCircle,
} from 'lucide-react';
import {
  AssessmentReport,
  GrammarMcqQuestion,
  ListeningMcqQuestion,
  SectionId,
} from '../types/assessment';
import { formatMmSs } from '../utils/speechHelpers';
import { BrandHeader } from './BrandHeader';

interface ReportViewProps {
  report: AssessmentReport;
  onRestart: () => void;
}

export const ReportView: React.FC<ReportViewProps> = ({ report, onRestart }) => {
  const [reviewTab, setReviewTab] = useState<'overview' | SectionId>('overview');

  const statusColor = (score: number) => {
    if (score >= 80) return { text: '#15803d', bg: '#ecfdf5', bar: '#16a34a' };
    if (score >= 65) return { text: '#0369a1', bg: '#e0f2fe', bar: '#0891b2' };
    if (score >= 50) return { text: '#b45309', bg: '#fffbeb', bar: '#d97706' };
    return { text: '#b91c1c', bg: '#fef2f2', bar: '#dc2626' };
  };

  const overallColors = statusColor(report.overallScore);
  const gsePercentPosition = Math.max(0, Math.min(100, ((report.gseScore - 10) / 80) * 100));

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <BrandHeader
        rightSlot={
          <div style={{ display: 'flex', gap: '10px' }} className="no-print">
            <button className="btn btn-outline" onClick={() => window.print()}>
              <Printer size={15} /> Print / Save PDF Report
            </button>
            <button className="btn btn-primary" onClick={onRestart}>
              <RotateCcw size={15} /> Practice Again
            </button>
          </div>
        }
      />

      <main style={{ maxWidth: '1240px', width: '100%', margin: '26px auto', padding: '0 24px 48px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {/* Executive Mercer Mettl SpeechX Score Banner */}
        <div
          className="card"
          style={{
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              background: 'linear-gradient(135deg, #0b1f44 0%, #102a5c 52%, #1248a8 100%)',
              color: '#ffffff',
              padding: '24px 28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '16px',
            }}
          >
            <div>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#7dd3fc', textTransform: 'uppercase', letterSpacing: '0.07em' }}>
                Mercer Mettl SpeechX • Candidate Performance Report
              </div>
              <h1 style={{ margin: '5px 0 4px', fontSize: '23px', fontWeight: 800 }}>
                {report.candidate.name} — Communication Assessment Report
              </h1>
              <div style={{ fontSize: '13px', color: '#dbeafe', display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                <span>Superset ID: <strong>{report.candidate.supersetId}</strong></span>
                <span>Drive: <strong>Analyst Trainee (2027)</strong></span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Clock size={13} /> Time Taken: <strong>{formatMmSs(report.durationUsedSeconds)}</strong>
                </span>
                <span>Mode: <strong>{report.candidate.mode === 'exam' ? 'Strict Exam' : 'Practice'}</strong></span>
              </div>
            </div>

            <div
              style={{
                background: report.cognizantVerdict.passedBenchmark ? 'rgba(22, 163, 74, 0.2)' : 'rgba(245, 158, 11, 0.22)',
                border: `1px solid ${report.cognizantVerdict.passedBenchmark ? '#4ade80' : '#fbbf24'}`,
                borderRadius: '10px',
                padding: '10px 16px',
                textAlign: 'right',
              }}
            >
              <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.06em', color: '#e2e8f0' }}>
                Cognizant Benchmark Verdict
              </div>
              <div style={{ fontSize: '15.5px', fontWeight: 800, color: '#ffffff', marginTop: '2px' }}>
                {report.cognizantVerdict.status}
              </div>
            </div>
          </div>

          <div className="report-hero-grid">
            {/* Overall Circular Gauge */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
              <div style={{ position: 'relative', width: '118px', height: '118px' }}>
                <svg viewBox="0 0 120 120" width="118" height="118">
                  <circle cx="60" cy="60" r="50" fill="none" stroke="#e2e8f0" strokeWidth="11" />
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke={overallColors.bar}
                    strokeWidth="11"
                    strokeLinecap="round"
                    strokeDasharray={`${(report.overallScore / 100) * 314.16} 314.16`}
                    transform="rotate(-90 60 60)"
                  />
                </svg>
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <span style={{ fontSize: '27px', fontWeight: 800, color: '#0f172a' }}>
                    {report.overallScore}%
                  </span>
                  <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>OVERALL</span>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                  <span
                    style={{
                      background: '#0b1f44',
                      color: '#ffffff',
                      padding: '4px 10px',
                      borderRadius: '6px',
                      fontWeight: 700,
                      fontSize: '13px',
                    }}
                  >
                    CEFR: {report.cefrLevel}
                  </span>
                  <span
                    style={{
                      background: overallColors.bg,
                      color: overallColors.text,
                      padding: '4px 10px',
                      borderRadius: '6px',
                      fontWeight: 700,
                      fontSize: '13px',
                    }}
                  >
                    GSE: {report.gseScore}/90
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '13px', color: '#4e5d73', maxWidth: '300px', lineHeight: 1.5 }}>
                  {report.cognizantVerdict.summary}
                </p>
              </div>
            </div>

            {/* GSE Benchmark Scale */}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px 16px' }}>
              <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0b1f44', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Award size={15} color="#1248a8" /> Global Scale of English (GSE) Benchmark
              </div>
              <div style={{ position: 'relative', height: '14px', borderRadius: '999px', background: 'linear-gradient(90deg, #ef4444 0%, #f59e0b 45%, #22c55e 75%, #0284c7 100%)', marginBottom: '10px' }}>
                <div
                  style={{
                    position: 'absolute',
                    left: `${gsePercentPosition}%`,
                    top: '-4px',
                    transform: 'translateX(-50%)',
                    width: '22px',
                    height: '22px',
                    borderRadius: '50%',
                    background: '#ffffff',
                    border: '3px solid #0b1f44',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
                  }}
                  title={`Your GSE: ${report.gseScore}`}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#4e5d73', fontWeight: 600 }}>
                <span>10 (A1)</span>
                <span>55+ GenC Target</span>
                <span>65+ Elevate</span>
                <span>90 (C2)</span>
              </div>
            </div>

            {/* Speaking Telemetry Quick Stats */}
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '14px 16px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '12.5px' }}>
              <div>
                <div style={{ color: '#64748b' }}>Avg Speaking Pace</div>
                <strong style={{ fontSize: '16px', color: '#0f172a' }}>{report.speakingAnalytics.avgWpm} WPM</strong>
              </div>
              <div>
                <div style={{ color: '#64748b' }}>Filler Words</div>
                <strong style={{ fontSize: '16px', color: report.speakingAnalytics.totalFillerWords > 3 ? '#d97706' : '#15803d' }}>
                  {report.speakingAnalytics.totalFillerWords}
                </strong>
              </div>
              <div>
                <div style={{ color: '#64748b' }}>Words Captured</div>
                <strong style={{ fontSize: '16px', color: '#0f172a' }}>{report.speakingAnalytics.totalWordsSpoken}</strong>
              </div>
              <div>
                <div style={{ color: '#64748b' }}>Proctoring Status</div>
                <strong style={{ fontSize: '13.5px', color: report.proctoringSummary.warningsCount === 0 ? '#15803d' : '#dc2626' }}>
                  {report.proctoringSummary.complianceStatus} ({report.proctoringSummary.warningsCount})
                </strong>
              </div>
            </div>
          </div>
        </div>

        {/* 4 Section Scorecards */}
        <div className="report-sections-grid">
          {report.sections.map((sec) => {
            const c = statusColor(sec.scorePercent);
            return (
              <div key={sec.sectionId} className="card" style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                  <div style={{ fontWeight: 700, fontSize: '14.5px', color: '#0b1f44' }}>{sec.sectionName}</div>
                  <span style={{ fontSize: '11px', fontWeight: 700, padding: '3px 8px', borderRadius: '999px', background: c.bg, color: c.text }}>
                    {sec.statusLabel}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '28px', fontWeight: 800, color: '#0f172a' }}>{sec.scorePercent}%</span>
                  <span style={{ fontSize: '12px', color: '#64748b' }}>
                    {sec.attempted}/{sec.total} Attempted
                  </span>
                </div>

                <div style={{ height: '7px', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${sec.scorePercent}%`, background: c.bar }} />
                </div>

                <div style={{ fontSize: '12px', color: '#4e5d73', display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' }}>
                  {Object.entries(sec.metrics).map(([k, v]) => (
                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>{k}</span>
                      <strong style={{ color: '#172334' }}>{v}</strong>
                    </div>
                  ))}
                </div>

                <ul style={{ margin: '6px 0 0', paddingLeft: '16px', fontSize: '12px', color: '#4e5d73', lineHeight: 1.45 }}>
                  {sec.feedback.map((fb, idx) => (
                    <li key={idx}>{fb}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Personalized Action Plan + Proctoring Audit */}
        <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '16px' }}>
          <div className="card" style={{ padding: '18px 20px' }}>
            <h2 style={{ margin: '0 0 10px', fontSize: '15.5px', fontWeight: 700, color: '#0b1f44', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <TrendingUp size={18} color="#1248a8" /> Action Plan Before Tomorrow’s Real Exam
            </h2>
            <ul style={{ margin: 0, paddingLeft: '18px', fontSize: '13.5px', color: '#334155', lineHeight: 1.65 }}>
              {report.actionPlan.map((tip, idx) => (
                <li key={idx} style={{ marginBottom: '5px' }}>{tip}</li>
              ))}
            </ul>
          </div>

          <div className="card" style={{ padding: '18px 20px' }}>
            <h2 style={{ margin: '0 0 10px', fontSize: '15.5px', fontWeight: 700, color: '#0b1f44', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ShieldCheck size={18} color={report.proctoringSummary.warningsCount === 0 ? '#15803d' : '#dc2626'} />
              MSB Proctoring Compliance Log
            </h2>
            {report.proctoringSummary.events.length === 0 ? (
              <div style={{ fontSize: '13.5px', color: '#15803d', background: '#f0fdf4', padding: '12px', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                Clean session! Zero tab switches, refresh attempts, or proctoring flags recorded.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '150px', overflowY: 'auto' }}>
                {report.proctoringSummary.events.map((evt) => (
                  <div
                    key={evt.id}
                    style={{
                      fontSize: '12px',
                      color: '#991b1b',
                      background: '#fef2f2',
                      border: '1px solid #fecaca',
                      padding: '8px 10px',
                      borderRadius: '6px',
                      display: 'flex',
                      gap: '7px',
                    }}
                  >
                    <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: '2px' }} />
                    <span>
                      <strong>{new Date(evt.timestamp).toLocaleTimeString()}:</strong> {evt.message}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Question-by-Question Detailed Audit */}
        <div className="card" style={{ overflow: 'hidden' }}>
          <div
            style={{
              padding: '16px 20px',
              borderBottom: '1px solid #dbe2ea',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
              background: '#fafbfd',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: '16px', color: '#0b1f44', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ClipboardCheck size={18} color="#1248a8" /> Detailed Question-by-Question Review & Recordings
            </div>

            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }} className="no-print">
              {(
                [
                  ['overview', `All Questions (${(report.questions ?? []).length})`],
                  ['pronunciation', `Pronunciation (${(report.questions ?? []).filter((q) => q.sectionId === 'pronunciation').length})`],
                  ['speaking', `Speaking (${(report.questions ?? []).filter((q) => q.sectionId === 'speaking').length})`],
                  ['grammar', `Grammar (${(report.questions ?? []).filter((q) => q.sectionId === 'grammar').length})`],
                  ['listening', `Listening (${(report.questions ?? []).filter((q) => q.sectionId === 'listening').length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  className={`btn ${reviewTab === key ? 'btn-primary' : 'btn-outline'}`}
                  style={{ padding: '6px 12px', fontSize: '12.5px' }}
                  onClick={() => setReviewTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {(report.questions ?? []).filter(
              (q) => reviewTab === 'overview' || q.sectionId === reviewTab
            ).map((q) => {
              if (q.kind === 'read_aloud' || q.kind === 'repeat_sentence' || q.kind === 'open_speaking') {
                const resp = report.spokenResponses[q.id];
                const score =
                  q.kind === 'read_aloud'
                    ? resp?.pronunciationAccuracy ?? 0
                    : resp?.fluencyScore ?? 0;

                return (
                  <div
                    key={q.id}
                    style={{
                      border: '1px solid #dbe2ea',
                      borderRadius: '8px',
                      padding: '14px 16px',
                      background: '#ffffff',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', flexWrap: 'wrap', gap: '8px' }}>
                      <div style={{ fontWeight: 700, fontSize: '14px', color: '#0b1f44', display: 'flex', alignItems: 'center', gap: '7px' }}>
                        <Mic size={15} color="#1248a8" />
                        {q.title} ({q.sectionId.toUpperCase()})
                      </div>
                      {resp ? (
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12px' }}>
                          <span style={{ background: '#f1f5f9', padding: '3px 8px', borderRadius: '6px', fontWeight: 600 }}>
                            {resp.wpm} WPM
                          </span>
                          <span style={{ background: '#f1f5f9', padding: '3px 8px', borderRadius: '6px', fontWeight: 600 }}>
                            Fillers: {resp.fillerCount}
                          </span>
                          <span
                            style={{
                              background: statusColor(score).bg,
                              color: statusColor(score).text,
                              padding: '3px 9px',
                              borderRadius: '999px',
                              fontWeight: 700,
                            }}
                          >
                            Score: {score}%
                          </span>
                        </div>
                      ) : (
                        <span style={{ fontSize: '12px', color: '#dc2626', fontWeight: 600 }}>
                          Not Attempted (0%)
                        </span>
                      )}
                    </div>

                    {/* Word-by-word match for Read Aloud & Repeat Sentence */}
                    {(q.kind === 'read_aloud' || q.kind === 'repeat_sentence') && (
                      <div style={{ marginBottom: '8px' }}>
                        <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '5px' }}>
                          Word-by-Word Pronunciation Alignment (Green = Matched, Red = Missed/Unclear):
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                          {resp?.matchedWords ? (
                            resp.matchedWords.map((mw, i) => (
                              <span
                                key={i}
                                style={{
                                  padding: '2px 7px',
                                  borderRadius: '5px',
                                  fontSize: '13px',
                                  fontWeight: 600,
                                  background: mw.matched ? '#dcfce7' : '#fee2e2',
                                  color: mw.matched ? '#166534' : '#991b1b',
                                }}
                              >
                                {mw.word}
                              </span>
                            ))
                          ) : (
                            <span style={{ fontSize: '13.5px', color: '#334155' }}>
                              “{q.kind === 'read_aloud' ? q.promptText : q.audioText}”
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {q.kind === 'open_speaking' && (
                      <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#1e293b', marginBottom: '8px' }}>
                        Prompt: {q.topicPrompt}
                      </div>
                    )}

                    {resp?.transcript ? (
                      <div style={{ fontSize: '13px', color: '#475569', background: '#f8fafc', padding: '8px 10px', borderRadius: '6px', marginBottom: '8px' }}>
                        <strong>Your Transcript:</strong> “{resp.transcript}”
                      </div>
                    ) : resp ? (
                      <div style={{ fontSize: '12.5px', color: '#92400e', background: '#fffbeb', padding: '8px 10px', borderRadius: '6px', marginBottom: '8px', border: '1px solid #fde68a' }}>
                        Audio was recorded, but Speech-to-Text captured 0 words (check microphone input gain or use Chrome/Edge).
                      </div>
                    ) : null}

                    {resp?.audioUrl && (
                      <audio controls src={resp.audioUrl} style={{ width: '100%', height: '32px' }} />
                    )}
                  </div>
                );
              }

              // Grammar & Listening MCQs
              const mcq = q as GrammarMcqQuestion | ListeningMcqQuestion;
              const resp = report.mcqResponses[mcq.id];
              const selected = resp?.selectedIndex ?? null;
              const isCorrect = selected === mcq.correctIndex;

              return (
                <div
                  key={mcq.id}
                  style={{
                    border: `1px solid ${isCorrect ? '#bbf7d0' : '#fecaca'}`,
                    borderRadius: '8px',
                    padding: '14px 16px',
                    background: '#ffffff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: 700, fontSize: '14px', color: '#0b1f44', display: 'flex', alignItems: 'center', gap: '7px' }}>
                      {isCorrect ? (
                        <CheckCircle2 size={16} color="#16a34a" />
                      ) : (
                        <XCircle size={16} color="#dc2626" />
                      )}
                      {mcq.title}
                      {'category' in mcq && (
                        <span style={{ fontSize: '11.5px', background: '#e0f2fe', color: '#0369a1', padding: '2px 8px', borderRadius: '999px' }}>
                          {mcq.category}
                        </span>
                      )}
                    </div>
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 700,
                        color: isCorrect ? '#15803d' : '#dc2626',
                      }}
                    >
                      {selected === null ? 'Unattempted' : isCorrect ? 'Correct' : 'Incorrect'}
                    </span>
                  </div>

                  {mcq.kind === 'listening_mcq' && (
                    <div style={{ fontSize: '12.5px', color: '#475569', background: '#f8fafc', padding: '8px 10px', borderRadius: '6px', marginBottom: '8px', display: 'flex', gap: '6px' }}>
                      <Volume2 size={14} color="#1248a8" style={{ flexShrink: 0, marginTop: '2px' }} />
                      <span>
                        <strong>{mcq.clipTitle} Script:</strong> “{mcq.clipText}”
                      </span>
                    </div>
                  )}

                  <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#0f172a', marginBottom: '8px', whiteSpace: 'pre-line' }}>
                    {mcq.questionText}
                  </div>

                  <div style={{ fontSize: '13px', display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '8px' }}>
                    <div>
                      <strong>Your Answer:</strong>{' '}
                      <span style={{ color: selected === null ? '#64748b' : isCorrect ? '#15803d' : '#dc2626' }}>
                        {selected !== null ? mcq.options[selected] : 'None selected'}
                      </span>
                    </div>
                    {!isCorrect && (
                      <div>
                        <strong>Correct Answer:</strong>{' '}
                        <span style={{ color: '#15803d', fontWeight: 600 }}>
                          {mcq.options[mcq.correctIndex]}
                        </span>
                      </div>
                    )}
                  </div>

                  <div style={{ fontSize: '12.5px', color: '#334155', background: '#eff6ff', padding: '8px 10px', borderRadius: '6px' }}>
                    <strong>Explanation:</strong> {mcq.explanation}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </main>
    </div>
  );
};
