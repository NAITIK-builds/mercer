export type SectionId = 'pronunciation' | 'speaking' | 'grammar' | 'listening';

export type QuestionKind =
  | 'read_aloud'
  | 'repeat_sentence'
  | 'open_speaking'
  | 'grammar_mcq'
  | 'listening_mcq';

export interface BaseQuestion {
  id: string;
  sectionId: SectionId;
  kind: QuestionKind;
  title: string;
  instruction: string;
}

export interface ReadAloudQuestion extends BaseQuestion {
  kind: 'read_aloud';
  promptText: string;
  focusPhonemes: string[];
  prepSeconds: number;
  recordSeconds: number;
}

export interface RepeatSentenceQuestion extends BaseQuestion {
  kind: 'repeat_sentence';
  audioText: string;
  prepSeconds: number;
  recordSeconds: number;
}

export interface OpenSpeakingQuestion extends BaseQuestion {
  kind: 'open_speaking';
  topicPrompt: string;
  bulletHints: string[];
  prepSeconds: number;
  recordSeconds: number;
  expectedKeywords: string[];
}

export interface GrammarMcqQuestion extends BaseQuestion {
  kind: 'grammar_mcq';
  category:
    | 'Error Spotting'
    | 'Sentence Correction'
    | 'Fill in the Blank'
    | 'Jumbled Sentence'
    | 'Reading Comprehension';
  passageId?: string;
  passage?: string;
  questionText: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  preserveOptionOrder?: boolean;
}

export interface ListeningMcqQuestion extends BaseQuestion {
  kind: 'listening_mcq';
  clipId: string;
  clipTitle: string;
  clipSpeakerLabel: string;
  clipText: string;
  questionText: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export type AssessmentQuestion =
  | ReadAloudQuestion
  | RepeatSentenceQuestion
  | OpenSpeakingQuestion
  | GrammarMcqQuestion
  | ListeningMcqQuestion;

export interface SectionConfig {
  id: SectionId;
  order: number;
  name: string;
  shortName: string;
  durationSeconds: number;
  description: string;
  rules: string[];
}

export interface WordMatchResult {
  word: string;
  matched: boolean;
}

export interface SpokenResponse {
  questionId: string;
  transcript: string;
  durationSeconds: number;
  activeSpeakingSeconds?: number;
  speechConfidence?: number;
  lexicalDiversity?: number;
  audioUrl?: string;
  recordedAt: number;
  wordCount: number;
  wpm: number;
  fillerCount: number;
  matchedWords?: WordMatchResult[];
  pronunciationAccuracy?: number;
  fluencyScore?: number;
  contentScore?: number;
  audioPlayedCount?: number;
}

export interface McqResponse {
  questionId: string;
  selectedIndex: number | null;
  markedForReview: boolean;
  visited: boolean;
  audioPlayedCount?: number;
}

export interface ProctoringEvent {
  id: string;
  timestamp: number;
  type:
    | 'tab_switch'
    | 'window_blur'
    | 'refresh_blocked'
    | 'fullscreen_exit'
    | 'mic_issue'
    | 'camera_off';
  message: string;
}

export type AssessmentMode = 'exam' | 'practice';

export interface CandidateProfile {
  name: string;
  supersetId: string;
  email: string;
  college: string;
  drive: string;
  mode: AssessmentMode;
}

export interface SectionReport {
  sectionId: SectionId;
  sectionName: string;
  scorePercent: number;
  attempted: number;
  total: number;
  correctOrPassed: number;
  statusLabel: 'Excellent' | 'Proficient' | 'Borderline' | 'Needs Improvement';
  metrics: Record<string, string | number>;
  feedback: string[];
}

export interface AssessmentReport {
  id: string;
  completedAt: number;
  candidate: CandidateProfile;
  durationUsedSeconds: number;
  overallScore: number;
  cefrLevel: 'A1' | 'A2' | 'B1' | 'B1+' | 'B2' | 'C1' | 'C2';
  gseScore: number;
  cognizantVerdict: {
    status:
      | 'Strong Pass (GenC Next / Elevate Ready)'
      | 'Pass (Analyst Trainee / GenC Ready)'
      | 'Borderline (Polish Required)'
      | 'Needs Focused Practice';
    passedBenchmark: boolean;
    summary: string;
  };
  sections: SectionReport[];
  speakingAnalytics: {
    avgWpm: number;
    totalWordsSpoken: number;
    totalFillerWords: number;
    avgPronunciationAccuracy: number;
    avgFluencyScore: number;
  };
  proctoringSummary: {
    warningsCount: number;
    events: ProctoringEvent[];
    complianceStatus: 'Clean Session' | 'Minor Warnings' | 'Flagged';
  };
  actionPlan: string[];
  questions: AssessmentQuestion[];
  spokenResponses: Record<string, SpokenResponse>;
  mcqResponses: Record<string, McqResponse>;
}
