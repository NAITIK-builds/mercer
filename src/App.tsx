import React, { useEffect, useState } from 'react';
import { AssessmentWorkspace } from './components/AssessmentWorkspace';
import { PreTestPortal } from './components/PreTestPortal';
import { ReportView } from './components/ReportView';
import { buildShuffledAssessment } from './data/assessmentData';
import { AssessmentQuestion, AssessmentReport, CandidateProfile } from './types/assessment';

const STORAGE_KEY = 'cognizant_comm_sim_reports_v2';

export const App: React.FC = () => {
  const [stage, setStage] = useState<'pretest' | 'exam' | 'report'>('pretest');
  const [candidate, setCandidate] = useState<CandidateProfile | null>(null);
  const [sessionQuestions, setSessionQuestions] = useState<AssessmentQuestion[]>([]);
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const [activeReport, setActiveReport] = useState<AssessmentReport | null>(null);
  const [pastReports, setPastReports] = useState<AssessmentReport[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as AssessmentReport[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    return () => {
      if (mediaStream) {
        mediaStream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [mediaStream]);

  const handleStartExam = (profile: CandidateProfile, stream: MediaStream | null) => {
    const freshQuestions = buildShuffledAssessment();
    setSessionQuestions(freshQuestions);
    setCandidate(profile);
    setMediaStream(stream);
    setStage('exam');
  };

  const handleFinishAssessment = (report: AssessmentReport) => {
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      setMediaStream(null);
    }

    const serializableSpoken = Object.fromEntries(
      Object.entries(report.spokenResponses).map(([k, v]) => [
        k,
        { ...v, audioUrl: undefined },
      ])
    );
    const reportForStorage: AssessmentReport = {
      ...report,
      spokenResponses: serializableSpoken,
    };

    const updated = [reportForStorage, ...pastReports].slice(0, 10);
    setPastReports(updated);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota issues
    }

    setActiveReport(report);
    setStage('report');
  };

  const handleRestart = () => {
    setActiveReport(null);
    setCandidate(null);
    setSessionQuestions([]);
    setStage('pretest');
  };

  if (stage === 'exam' && candidate) {
    return (
      <AssessmentWorkspace
        candidate={candidate}
        questions={sessionQuestions}
        mediaStream={mediaStream}
        onFinishAssessment={handleFinishAssessment}
      />
    );
  }

  if (stage === 'report' && activeReport) {
    return <ReportView report={activeReport} onRestart={handleRestart} />;
  }

  return (
    <PreTestPortal
      onStartExam={handleStartExam}
      pastReports={pastReports}
      onViewPastReport={(rpt) => {
        setActiveReport(rpt);
        setStage('report');
      }}
    />
  );
};

export default App;
