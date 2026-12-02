import { ASSESSMENT_SECTIONS } from '../data/assessmentData';
import {
  AssessmentQuestion,
  AssessmentReport,
  CandidateProfile,
  GrammarMcqQuestion,
  ListeningMcqQuestion,
  McqResponse,
  OpenSpeakingQuestion,
  ProctoringEvent,
  ReadAloudQuestion,
  RepeatSentenceQuestion,
  SectionReport,
  SpokenResponse,
  WordMatchResult,
} from '../types/assessment';

const FILLER_WORDS = [
  'um',
  'uh',
  'er',
  'ah',
  'hmm',
  'like',
  'basically',
  'actually',
  'literally',
];

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ORDINALS: Record<string, string> = {
  '1st': 'first', '2nd': 'second', '3rd': 'third', '4th': 'fourth', '5th': 'fifth',
  '6th': 'sixth', '7th': 'seventh', '8th': 'eighth', '9th': 'ninth', '10th': 'tenth',
  '11th': 'eleventh', '12th': 'twelfth', '13th': 'thirteenth', '14th': 'fourteenth',
  '15th': 'fifteenth', '16th': 'sixteenth', '17th': 'seventeenth', '18th': 'eighteenth',
  '19th': 'nineteenth', '20th': 'twentieth', '30th': 'thirtieth',
};

function numberToWords(num: number): string[] {
  if (!Number.isFinite(num) || num < 0 || num >= 10000) return [String(num)];
  if (num < 20) return [ONES[num]];
  if (num < 100) {
    const t = Math.floor(num / 10);
    const o = num % 10;
    return o === 0 ? [TENS[t]] : [TENS[t], ONES[o]];
  }
  if (num < 1000) {
    const h = Math.floor(num / 100);
    const rem = num % 100;
    return rem === 0 ? [ONES[h], 'hundred'] : [ONES[h], 'hundred', ...numberToWords(rem)];
  }
  const th = Math.floor(num / 1000);
  const rem = num % 1000;
  return rem === 0 ? [ONES[th], 'thousand'] : [ONES[th], 'thousand', ...numberToWords(rem)];
}

function expandToken(raw: string): string[] {
  const lower = raw.toLowerCase().replace(/[’']/g, '');
  if (!lower) return [];

  // Handle time like "5:00"
  const timeMatch = lower.match(/^(\d{1,2}):00$/);
  if (timeMatch) {
    return [...numberToWords(Number(timeMatch[1])), 'oclock'];
  }

  // Handle percentages like "35%"
  const expandedPercent = lower.replace(/%/g, ' percent ');

  // Split hyphens and slashes into separate words
  const parts = expandedPercent
    .split(/[-/\s]+/)
    .map((p) => p.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);

  const out: string[] = [];
  for (const part of parts) {
    if (ORDINALS[part]) {
      out.push(ORDINALS[part]);
    } else if (/^\d+$/.test(part)) {
      out.push(...numberToWords(Number(part)));
    } else {
      out.push(part);
    }
  }
  return out;
}

export function tokenizeText(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .flatMap(expandToken)
    .filter(Boolean);
}

export function countFillers(transcript: string): number {
  const lower = transcript.toLowerCase();
  let count = 0;
  for (const filler of FILLER_WORDS) {
    const regex = new RegExp(`\\b${filler}\\b`, 'gi');
    const matches = lower.match(regex);
    if (matches) count += matches.length;
  }
  const youKnowMatches = lower.match(/\byou know\b/gi);
  if (youKnowMatches) count += youKnowMatches.length;
  return count;
}

/**
 * Computes longest-common-subsequence word alignment between expected prompt words
 * and the candidate's spoken transcript so the report can highlight exact missed words.
 */
export function evaluateWordMatch(
  expectedText: string,
  spokenTranscript: string
): { matchedWords: WordMatchResult[]; accuracyPercent: number } {
  const rawExpected = expectedText.trim().split(/\s+/).filter(Boolean);
  const expectedTokenGroups = rawExpected.map(expandToken);
  const expectedFlat: { wordIdx: number; token: string }[] = [];
  expectedTokenGroups.forEach((tokens, wordIdx) => {
    for (const token of tokens) {
      expectedFlat.push({ wordIdx, token });
    }
  });

  const spokenNorm = tokenizeText(spokenTranscript);

  if (expectedFlat.length === 0) {
    return { matchedWords: [], accuracyPercent: 0 };
  }
  if (spokenNorm.length === 0) {
    return {
      matchedWords: rawExpected.map((w) => ({ word: w, matched: false })),
      accuracyPercent: 0,
    };
  }

  // Build LCS table on flattened sub-tokens
  const m = expectedFlat.length;
  const n = spokenNorm.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array(n + 1).fill(0)
  );

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (expectedFlat[i - 1].token === spokenNorm[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }

  const flatMatched = new Array<boolean>(m).fill(false);
  let i = m;
  let j = n;
  while (i > 0 && j > 0) {
    if (expectedFlat[i - 1].token === spokenNorm[j - 1]) {
      flatMatched[i - 1] = true;
      i--;
      j--;
    } else if (dp[i - 1][j] >= dp[i][j - 1]) {
      i--;
    } else {
      j--;
    }
  }

  const wordTokenCounts = new Array<number>(rawExpected.length).fill(0);
  const wordTokenHits = new Array<number>(rawExpected.length).fill(0);
  expectedFlat.forEach((item, idx) => {
    wordTokenCounts[item.wordIdx] += 1;
    if (flatMatched[idx]) wordTokenHits[item.wordIdx] += 1;
  });

  const matchedFlags = rawExpected.map((_, idx) => {
    const total = wordTokenCounts[idx];
    return total > 0 && wordTokenHits[idx] === total;
  });

  const matchedCount = flatMatched.filter(Boolean).length;
  const accuracyPercent = Math.round((matchedCount / m) * 100);

  return {
    matchedWords: rawExpected.map((word, idx) => ({
      word,
      matched: matchedFlags[idx],
    })),
    accuracyPercent,
  };
}

const DISCOURSE_MARKERS = [
  'because', 'therefore', 'however', 'although', 'though', 'since', 'while',
  'first', 'firstly', 'second', 'secondly', 'finally', 'overall', 'moreover',
  'additionally', 'example', 'instance', 'instead', 'consequently', 'result',
  'initially', 'afterward', 'meanwhile', 'eventually',
];

function stemPrefixMatch(word: string, keyword: string): boolean {
  const w = word.toLowerCase();
  const k = keyword.toLowerCase();
  if (w === k) return true;
  if (k.length >= 4 && w.startsWith(k.slice(0, Math.max(4, k.length - 1)))) return true;
  return false;
}

/**
 * Scores a single spoken response using real acoustic/linguistic telemetry:
 * word-level LCS accuracy, active speaking rate (WPM), ASR confidence,
 * filler-word density, lexical diversity, and discourse connectors.
 */
export function scoreSpokenResponse(
  question: AssessmentQuestion,
  transcript: string,
  durationSeconds: number,
  audioUrl?: string,
  audioPlayedCount?: number,
  telemetry?: {
    activeSpeakingSeconds?: number;
    speechConfidence?: number;
  }
): SpokenResponse {
  const words = tokenizeText(transcript);
  const wordCount = words.length;
  const safeTotalDuration = Math.max(durationSeconds, 1);
  const activeSec = Math.max(
    1,
    Math.min(safeTotalDuration, telemetry?.activeSpeakingSeconds ?? safeTotalDuration)
  );
  const wpm = wordCount > 0 ? Math.round((wordCount / activeSec) * 60) : 0;
  const fillerCount = countFillers(transcript);
  const uniqueRatio =
    wordCount > 0 ? Math.round((new Set(words).size / wordCount) * 100) : 0;
  const asrConfidence =
    typeof telemetry?.speechConfidence === 'number' && telemetry.speechConfidence > 0
      ? Math.round(telemetry.speechConfidence)
      : undefined;

  // Ideal spoken/read rate: 110–160 WPM
  let paceScore = 0;
  if (wordCount === 0) {
    paceScore = 0;
  } else if (wpm >= 105 && wpm <= 165) {
    paceScore = 100;
  } else if (wpm >= 85 && wpm < 105) {
    paceScore = 82;
  } else if (wpm > 165 && wpm <= 195) {
    paceScore = 84;
  } else if (wpm >= 65 && wpm < 85) {
    paceScore = 64;
  } else {
    paceScore = 48;
  }

  const fillerPenalty = Math.min(fillerCount * 7, 35);

  if (question.kind === 'read_aloud') {
    const q = question as ReadAloudQuestion;
    const { matchedWords, accuracyPercent } = evaluateWordMatch(
      q.promptText,
      transcript
    );
    const pronunciationAccuracy =
      wordCount === 0
        ? 0
        : asrConfidence !== undefined
          ? Math.round(accuracyPercent * 0.82 + asrConfidence * 0.18)
          : accuracyPercent;
    const fluencyScore =
      wordCount === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              100,
              Math.round(accuracyPercent * 0.65 + paceScore * 0.35 - fillerPenalty)
            )
          );
    return {
      questionId: question.id,
      transcript,
      durationSeconds: safeTotalDuration,
      activeSpeakingSeconds: activeSec,
      speechConfidence: asrConfidence,
      lexicalDiversity: uniqueRatio,
      audioUrl,
      recordedAt: Date.now(),
      wordCount,
      wpm,
      fillerCount,
      matchedWords,
      pronunciationAccuracy,
      fluencyScore,
      audioPlayedCount,
    };
  }

  if (question.kind === 'repeat_sentence') {
    const q = question as RepeatSentenceQuestion;
    const { matchedWords, accuracyPercent } = evaluateWordMatch(
      q.audioText,
      transcript
    );
    const pronunciationAccuracy =
      wordCount === 0
        ? 0
        : asrConfidence !== undefined
          ? Math.round(accuracyPercent * 0.82 + asrConfidence * 0.18)
          : accuracyPercent;
    const fluencyScore =
      wordCount === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              100,
              Math.round(accuracyPercent * 0.72 + paceScore * 0.28 - fillerPenalty)
            )
          );
    return {
      questionId: question.id,
      transcript,
      durationSeconds: safeTotalDuration,
      activeSpeakingSeconds: activeSec,
      speechConfidence: asrConfidence,
      lexicalDiversity: uniqueRatio,
      audioUrl,
      recordedAt: Date.now(),
      wordCount,
      wpm,
      fillerCount,
      matchedWords,
      pronunciationAccuracy,
      fluencyScore,
      audioPlayedCount,
    };
  }

  // Open speaking — purely grounded in captured linguistic features
  const q = question as OpenSpeakingQuestion;
  const keywordHits = q.expectedKeywords.filter((k) =>
    words.some((w) => stemPrefixMatch(w, k))
  ).length;
  const keywordScore = Math.min(100, Math.round((keywordHits / 3) * 100));
  const discourseHits = DISCOURSE_MARKERS.filter((m) => words.includes(m)).length;
  const structureScore = Math.min(100, Math.round((discourseHits / 3) * 100));
  const diversityScore =
    wordCount >= 10 ? Math.min(100, Math.round((uniqueRatio / 72) * 100)) : 30;
  const lengthScore =
    wordCount >= 45
      ? 100
      : wordCount >= 30
        ? 84
        : wordCount >= 18
          ? 65
          : wordCount >= 8
            ? 42
            : wordCount > 0
              ? 22
              : 0;

  const contentScore =
    wordCount === 0
      ? 0
      : Math.round(
          lengthScore * 0.45 +
            keywordScore * 0.3 +
            structureScore * 0.15 +
            diversityScore * 0.1
        );

  const fluencyScore =
    wordCount === 0
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(
              paceScore * 0.42 +
                lengthScore * 0.33 +
                structureScore * 0.15 +
                diversityScore * 0.1 -
                fillerPenalty
            )
          )
        );

  const pronunciationAccuracy =
    wordCount === 0
      ? 0
      : asrConfidence !== undefined
        ? Math.max(0, Math.min(100, Math.round(asrConfidence - fillerPenalty * 0.25)))
        : Math.max(0, Math.min(100, Math.round(fluencyScore * 0.5 + diversityScore * 0.5)));

  return {
    questionId: question.id,
    transcript,
    durationSeconds: safeTotalDuration,
    activeSpeakingSeconds: activeSec,
    speechConfidence: asrConfidence,
    lexicalDiversity: uniqueRatio,
    audioUrl,
    recordedAt: Date.now(),
    wordCount,
    wpm,
    fillerCount,
    pronunciationAccuracy,
    fluencyScore,
    contentScore,
    audioPlayedCount,
  };
}

function getStatusLabel(
  score: number
): 'Excellent' | 'Proficient' | 'Borderline' | 'Needs Improvement' {
  if (score >= 82) return 'Excellent';
  if (score >= 65) return 'Proficient';
  if (score >= 50) return 'Borderline';
  return 'Needs Improvement';
}

function mapScoreToCefrAndGse(overallScore: number): {
  cefrLevel: 'A1' | 'A2' | 'B1' | 'B1+' | 'B2' | 'C1' | 'C2';
  gseScore: number;
} {
  // Pearson Global Scale of English (10–90) aligned directly with 0–100% performance
  const gseScore = Math.max(10, Math.min(90, Math.round(10 + overallScore * 0.8)));
  let cefrLevel: 'A1' | 'A2' | 'B1' | 'B1+' | 'B2' | 'C1' | 'C2' = 'A1';
  if (gseScore >= 85) cefrLevel = 'C2';
  else if (gseScore >= 76) cefrLevel = 'C1';
  else if (gseScore >= 59) cefrLevel = 'B2';
  else if (gseScore >= 51) cefrLevel = 'B1+';
  else if (gseScore >= 43) cefrLevel = 'B1';
  else if (gseScore >= 30) cefrLevel = 'A2';
  return { cefrLevel, gseScore };
}

export function generateAssessmentReport(params: {
  candidate: CandidateProfile;
  questions: AssessmentQuestion[];
  durationUsedSeconds: number;
  spokenResponses: Record<string, SpokenResponse>;
  mcqResponses: Record<string, McqResponse>;
  proctoringEvents: ProctoringEvent[];
}): AssessmentReport {
  const {
    candidate,
    questions,
    durationUsedSeconds,
    spokenResponses,
    mcqResponses,
    proctoringEvents,
  } = params;

  // 1. Pronunciation Section
  const proQuestions = questions.filter(
    (q): q is ReadAloudQuestion => q.sectionId === 'pronunciation'
  );
  const proResponses = proQuestions.map((q) => spokenResponses[q.id]).filter(Boolean);
  const proAttempted = proResponses.length;
  const proAvgAcc =
    proQuestions.length > 0
      ? Math.round(
          proQuestions.reduce(
            (sum, q) => sum + (spokenResponses[q.id]?.pronunciationAccuracy ?? 0),
            0
          ) / proQuestions.length
        )
      : 0;
  const proPassed = proResponses.filter((r) => (r.pronunciationAccuracy ?? 0) >= 65).length;

  const proAttemptedAvg =
    proAttempted > 0
      ? Math.round(
          proResponses.reduce((sum, r) => sum + (r.pronunciationAccuracy ?? 0), 0) /
            proAttempted
        )
      : 0;

  const proReport: SectionReport = {
    sectionId: 'pronunciation',
    sectionName: ASSESSMENT_SECTIONS[0].shortName,
    scorePercent: proAvgAcc,
    attempted: proAttempted,
    total: proQuestions.length,
    correctOrPassed: proPassed,
    statusLabel: getStatusLabel(proAvgAcc),
    metrics: {
      'Overall Section Score': `${proAvgAcc}%`,
      'Attempted Items Avg': `${proAttemptedAvg}%`,
      'Sentences Cleared (≥65%)': `${proPassed} / ${proQuestions.length}`,
      'Avg Pace': `${
        proAttempted > 0
          ? Math.round(proResponses.reduce((s, r) => s + r.wpm, 0) / proAttempted)
          : 0
      } WPM`,
    },
    feedback: [
      proAvgAcc >= 75
        ? 'Clear articulation on multi-syllable corporate terms and consonant endings.'
        : 'Practice reading multi-syllable words slowly and hitting -ed / -s endings distinctly.',
      proAttempted < proQuestions.length
        ? `You attempted ${proAttempted} of ${proQuestions.length} sentences. In the actual test, complete all items before the timer runs out.`
        : 'All read-aloud items completed within time.',
    ],
  };

  // 2. Speaking / Fluency Section
  const spkQuestions = questions.filter(
    (q) => q.sectionId === 'speaking'
  );
  const spkResponses = spkQuestions.map((q) => spokenResponses[q.id]).filter(Boolean);
  const spkAttempted = spkResponses.length;
  const spkAvgFluency =
    spkQuestions.length > 0
      ? Math.round(
          spkQuestions.reduce(
            (sum, q) => sum + (spokenResponses[q.id]?.fluencyScore ?? 0),
            0
          ) / spkQuestions.length
        )
      : 0;
  const spkPassed = spkResponses.filter((r) => (r.fluencyScore ?? 0) >= 65).length;
  const spkFillers = spkResponses.reduce((s, r) => s + r.fillerCount, 0);
  const spkAvgWpm =
    spkAttempted > 0
      ? Math.round(spkResponses.reduce((s, r) => s + r.wpm, 0) / spkAttempted)
      : 0;

  const spkAttemptedAvg =
    spkAttempted > 0
      ? Math.round(
          spkResponses.reduce((sum, r) => sum + (r.fluencyScore ?? 0), 0) /
            spkAttempted
        )
      : 0;

  const spkReport: SectionReport = {
    sectionId: 'speaking',
    sectionName: ASSESSMENT_SECTIONS[1].shortName,
    scorePercent: spkAvgFluency,
    attempted: spkAttempted,
    total: spkQuestions.length,
    correctOrPassed: spkPassed,
    statusLabel: getStatusLabel(spkAvgFluency),
    metrics: {
      'Overall Section Score': `${spkAvgFluency}%`,
      'Attempted Items Avg': `${spkAttemptedAvg}%`,
      'Average Pace': `${spkAvgWpm} WPM`,
      'Filler Words Detected': spkFillers,
    },
    feedback: [
      spkAvgWpm >= 105 && spkAvgWpm <= 165
        ? `Strong conversational pace (${spkAvgWpm} WPM), right in Mercer SpeechX's sweet spot.`
        : spkAvgWpm === 0
          ? 'No speech transcript captured — verify your browser mic permissions before tomorrow.'
          : spkAvgWpm < 105
            ? `Your pace (${spkAvgWpm} WPM) was slightly slow; aim for 115–145 WPM with fewer pauses.`
            : `Your pace (${spkAvgWpm} WPM) was fast; slow down slightly for clearer phoneme recognition.`,
      spkFillers > 3
        ? `Detected ${spkFillers} filler words ("um", "like", "basically"). Replace fillers with brief silent pauses.`
        : 'Minimal filler words — smooth, confident delivery.',
    ],
  };

  // 3. Grammar Section
  const grmQuestions = questions.filter(
    (q): q is GrammarMcqQuestion => q.sectionId === 'grammar'
  );
  const grmAttempted = grmQuestions.filter(
    (q) => mcqResponses[q.id]?.selectedIndex !== null && mcqResponses[q.id]?.selectedIndex !== undefined
  ).length;
  const grmCorrect = grmQuestions.filter(
    (q) => mcqResponses[q.id]?.selectedIndex === q.correctIndex
  ).length;
  const grmScore = Math.round((grmCorrect / grmQuestions.length) * 100);

  const grmReport: SectionReport = {
    sectionId: 'grammar',
    sectionName: ASSESSMENT_SECTIONS[2].shortName,
    scorePercent: grmScore,
    attempted: grmAttempted,
    total: grmQuestions.length,
    correctOrPassed: grmCorrect,
    statusLabel: getStatusLabel(grmScore),
    metrics: {
      'Accuracy': `${grmScore}%`,
      'Correct Answers': `${grmCorrect} / ${grmQuestions.length}`,
      'Unattempted': grmQuestions.length - grmAttempted,
    },
    feedback: [
      grmScore >= 75
        ? 'Solid command over subject-verb agreement, tenses, and para-jumbles.'
        : 'Review the explanations below for Subject-Verb Agreement, Conditionals, and Prepositions.',
      grmAttempted < grmQuestions.length
        ? 'Remember there is no negative marking on standard Cognizant Grammar MCQs — attempt every question!'
        : 'Great completion rate — all grammar items answered.',
    ],
  };

  // 4. Listening Comprehension Section
  const lstQuestions = questions.filter(
    (q): q is ListeningMcqQuestion => q.sectionId === 'listening'
  );
  const lstAttempted = lstQuestions.filter(
    (q) => mcqResponses[q.id]?.selectedIndex !== null && mcqResponses[q.id]?.selectedIndex !== undefined
  ).length;
  const lstCorrect = lstQuestions.filter(
    (q) => mcqResponses[q.id]?.selectedIndex === q.correctIndex
  ).length;
  const lstScore = Math.round((lstCorrect / lstQuestions.length) * 100);

  const lstReport: SectionReport = {
    sectionId: 'listening',
    sectionName: ASSESSMENT_SECTIONS[3].shortName,
    scorePercent: lstScore,
    attempted: lstAttempted,
    total: lstQuestions.length,
    correctOrPassed: lstCorrect,
    statusLabel: getStatusLabel(lstScore),
    metrics: {
      'Accuracy': `${lstScore}%`,
      'Correct Answers': `${lstCorrect} / ${lstQuestions.length}`,
      'Unattempted': lstQuestions.length - lstAttempted,
    },
    feedback: [
      lstScore >= 70
        ? 'Strong active listening and detail retention on single-play audio clips.'
        : 'Preview the questions on screen BEFORE clicking Play Audio so you know which numbers/facts to catch.',
    ],
  };

  // Overall weighted score (Mercer Mettl Communication weights spoken heavily ~55%, written/listening ~45%)
  const overallScore = Math.round(
    proAvgAcc * 0.25 + spkAvgFluency * 0.30 + grmScore * 0.22 + lstScore * 0.23
  );
  const { cefrLevel, gseScore } = mapScoreToCefrAndGse(overallScore);

  const allSpoken = [...proResponses, ...spkResponses];
  const totalWordsSpoken = allSpoken.reduce((s, r) => s + r.wordCount, 0);
  const totalFillerWords = allSpoken.reduce((s, r) => s + r.fillerCount, 0);
  const avgWpm =
    allSpoken.length > 0
      ? Math.round(allSpoken.reduce((s, r) => s + r.wpm, 0) / allSpoken.length)
      : 0;

  let verdict: AssessmentReport['cognizantVerdict'];
  if (gseScore >= 65) {
    verdict = {
      status: 'Strong Pass (GenC Next / Elevate Ready)',
      passedBenchmark: true,
      summary:
        'Your performance exceeds Cognizant’s upper benchmark (~65+ GSE / B2+). Maintain this clarity and calm pacing tomorrow.',
    };
  } else if (gseScore >= 55) {
    verdict = {
      status: 'Pass (Analyst Trainee / GenC Ready)',
      passedBenchmark: true,
      summary:
        'You meet the expected Cognizant Analyst Trainee communication benchmark (~55–58+ GSE / B1+). Focus on polishing weak sections below.',
    };
  } else if (gseScore >= 46) {
    verdict = {
      status: 'Borderline (Polish Required)',
      passedBenchmark: false,
      summary:
        'You are close to the cutoff. Do one more focused practice session tonight on speaking fluency and single-play listening.',
    };
  } else {
    verdict = {
      status: 'Needs Focused Practice',
      passedBenchmark: false,
      summary:
        'Check your microphone setup and practice speaking complete, clear sentences without skipping items.',
    };
  }

  const actionPlan: string[] = [];
  if (proAvgAcc < 70) {
    actionPlan.push(
      'Pronunciation: Speak 10% slower and deliberately sound out final consonants (-ed, -s, -t) on Read Aloud sentences.'
    );
  }
  if (spkAvgFluency < 70) {
    actionPlan.push(
      'Speaking/Fluency: In Repeat Sentences, mentally chunk the sentence into 2–3 phrases. For Open Prompts, use the PREP framework (Point → Reason → Example → Point).'
    );
  }
  if (grmScore < 75) {
    actionPlan.push(
      'Grammar: Revise Subject-Verb Agreement (Neither/Nor, Each of), Third Conditionals, and Preposition collocations before tomorrow.'
    );
  }
  if (lstScore < 75) {
    actionPlan.push(
      'Listening: Since clips play only ONCE on Mettl, read all MCQ choices for that clip first so your brain filters for the exact numbers, names, and actions.'
    );
  }
  if (proctoringEvents.length > 0) {
    actionPlan.push(
      `Proctoring Alert: You triggered ${proctoringEvents.length} compliance warning(s). Tomorrow in MSB, DO NOT switch tabs, press F5/Refresh, or move out of the webcam frame.`
    );
  }
  if (actionPlan.length === 0) {
    actionPlan.push(
      'All four pillars are strong! Tonight, verify your Mercer Secure Browser (MSB) installation, wired/USB headset mic, and plain well-lit webcam backdrop.'
    );
  }

  return {
    id: `rpt-${Date.now()}`,
    completedAt: Date.now(),
    candidate,
    durationUsedSeconds,
    overallScore,
    cefrLevel,
    gseScore,
    cognizantVerdict: verdict,
    sections: [proReport, spkReport, grmReport, lstReport],
    speakingAnalytics: {
      avgWpm,
      totalWordsSpoken,
      totalFillerWords,
      avgPronunciationAccuracy: proAvgAcc,
      avgFluencyScore: spkAvgFluency,
    },
    proctoringSummary: {
      warningsCount: proctoringEvents.length,
      events: proctoringEvents,
      complianceStatus:
        proctoringEvents.length === 0
          ? 'Clean Session'
          : proctoringEvents.length <= 2
            ? 'Minor Warnings'
            : 'Flagged',
    },
    actionPlan,
    questions,
    spokenResponses,
    mcqResponses,
  };
}
