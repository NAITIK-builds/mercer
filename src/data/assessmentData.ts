import {
  AssessmentQuestion,
  GrammarMcqQuestion,
  ListeningMcqQuestion,
  SectionConfig,
} from '../types/assessment';
import {
  GRAMMAR_RC_GROUPS,
  GRAMMAR_STANDALONE_POOL,
  LISTENING_CLIP_GROUPS,
  OPEN_SPEAKING_POOL,
  READ_ALOUD_POOL,
  REPEAT_SENTENCE_POOL,
} from './questionBank';

export const ASSESSMENT_SECTIONS: SectionConfig[] = [
  {
    id: 'pronunciation',
    order: 1,
    name: 'Section 1: Pronunciation',
    shortName: 'Pronunciation',
    durationSeconds: 12 * 60,
    description:
      'Read each displayed sentence aloud clearly and naturally. SpeechX evaluates phoneme articulation, word endings (-ed, -s), stress, and clarity.',
    rules: [
      'Speak at a steady, natural pace—neither rushed nor robotic.',
      'Pronounce word endings clearly (plural -s, past tense -ed).',
      'In Exam Mode, once recording finishes, the response locks and cannot be re-recorded.',
    ],
  },
  {
    id: 'speaking',
    order: 2,
    name: 'Section 2: Speaking / Fluency',
    shortName: 'Speaking / Fluency',
    durationSeconds: 18 * 60,
    description:
      'Part A tests Repeat Sentences (listen once and repeat verbatim). Part B tests spontaneous Speaking / Fluency on Cognizant workplace scenarios.',
    rules: [
      'In Repeat Sentence items, the audio prompt plays only ONCE. Recording starts right after the beep.',
      'In Open Speaking items, use the 15s prep timer to organize 3 crisp points.',
      'Avoid filler words ("um", "uh", "like") and long silent gaps.',
    ],
  },
  {
    id: 'grammar',
    order: 3,
    name: 'Section 3: Grammar',
    shortName: 'Grammar',
    durationSeconds: 15 * 60,
    description:
      'Objective multiple-choice questions testing error spotting, sentence correction, tenses, prepositions, jumbled sentences, and reading comprehension.',
    rules: [
      'Use "Mark for Review" to flag tricky items and revisit them via the Question Palette.',
      'Use "Clear Response" if you want to deselect an option.',
      'No negative marking — attempt every question before time expires.',
    ],
  },
  {
    id: 'listening',
    order: 4,
    name: 'Section 4: Listening Comprehension',
    shortName: 'Listening Comprehension',
    durationSeconds: 15 * 60,
    description:
      'Listen to workplace standups, client calls, and security briefings, then answer comprehension questions based on what you heard.',
    rules: [
      'CRITICAL: Each listening audio clip can be played ONLY ONCE in Exam Mode, after which Play is disabled.',
      'Scan the questions for that clip before clicking Play Audio Clip.',
      'Note down key names, numbers, dates, and action items mentally.',
    ],
  },
];

export const POOL_TOTALS = {
  pronunciation: READ_ALOUD_POOL.length,
  repeat: REPEAT_SENTENCE_POOL.length,
  openSpeaking: OPEN_SPEAKING_POOL.length,
  grammar:
    GRAMMAR_STANDALONE_POOL.length +
    GRAMMAR_RC_GROUPS.reduce((s, g) => s + g.length, 0),
  listening: LISTENING_CLIP_GROUPS.reduce((s, g) => s + g.length, 0),
};

export const SESSION_COUNTS = {
  pronunciation: 12,
  repeat: 10,
  openSpeaking: 4,
  grammarStandalone: 15,
  grammarRcGroups: 1, // 3 questions -> total 18 grammar questions
  listeningClips: 4, // 12 listening questions
};

const SEEN_IDS_KEY = 'cognizant_comm_seen_ids_v1';

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function loadSeenIds(): Set<string> {
  try {
    const raw = localStorage.getItem(SEEN_IDS_KEY);
    return raw ? new Set(JSON.parse(raw) as string[]) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenIds(ids: Set<string>): void {
  try {
    localStorage.setItem(SEEN_IDS_KEY, JSON.stringify([...ids]));
  } catch {
    // ignore storage errors
  }
}

/**
 * Picks `count` items from `pool`, prioritizing items not seen in recent sessions.
 */
function pickFreshShuffled<T extends { id: string }>(
  pool: T[],
  count: number,
  seen: Set<string>
): T[] {
  const unseen = shuffleArray(pool.filter((item) => !seen.has(item.id)));
  const alreadySeen = shuffleArray(pool.filter((item) => seen.has(item.id)));
  const combined = [...unseen, ...alreadySeen];
  const picked = combined.slice(0, Math.min(count, pool.length));
  picked.forEach((item) => seen.add(item.id));
  return picked;
}

function shuffleMcqOptions<T extends GrammarMcqQuestion | ListeningMcqQuestion>(
  q: T
): T {
  if ('preserveOptionOrder' in q && q.preserveOptionOrder) {
    return { ...q };
  }
  const indexed = q.options.map((text, idx) => ({
    text,
    isCorrect: idx === q.correctIndex,
  }));
  const shuffled = shuffleArray(indexed);
  return {
    ...q,
    options: shuffled.map((o) => o.text),
    correctIndex: shuffled.findIndex((o) => o.isCorrect),
  };
}

/**
 * Generates a freshly shuffled 56-question Cognizant Communication Assessment
 * drawn from the 125-question pool, prioritizing unseen questions across sessions.
 */
export function buildShuffledAssessment(): AssessmentQuestion[] {
  const seen = loadSeenIds();

  // Reset seen pool if almost everything has been practiced
  const totalPoolSize =
    POOL_TOTALS.pronunciation +
    POOL_TOTALS.repeat +
    POOL_TOTALS.openSpeaking +
    POOL_TOTALS.grammar +
    POOL_TOTALS.listening;
  if (seen.size > totalPoolSize * 0.85) {
    seen.clear();
  }

  // 1. Pronunciation (12 Read Aloud)
  const pronunciation = pickFreshShuffled(
    READ_ALOUD_POOL,
    SESSION_COUNTS.pronunciation,
    seen
  ).map((q, idx) => ({
    ...q,
    title: `Read Aloud ${idx + 1} of ${SESSION_COUNTS.pronunciation}`,
  }));

  // 2. Speaking / Fluency (10 Repeat Sentences + 4 Open Speaking)
  const repeat = pickFreshShuffled(
    REPEAT_SENTENCE_POOL,
    SESSION_COUNTS.repeat,
    seen
  ).map((q, idx) => ({
    ...q,
    title: `Repeat Sentence ${idx + 1} of ${SESSION_COUNTS.repeat}`,
  }));

  const openSpeaking = pickFreshShuffled(
    OPEN_SPEAKING_POOL,
    SESSION_COUNTS.openSpeaking,
    seen
  ).map((q, idx) => ({
    ...q,
    title: `Spontaneous Speaking ${idx + 1} of ${SESSION_COUNTS.openSpeaking}`,
  }));

  // 3. Grammar (15 Standalone + 1 RC Passage Group of 3 = 18 items)
  const standaloneGrammar = pickFreshShuffled(
    GRAMMAR_STANDALONE_POOL,
    SESSION_COUNTS.grammarStandalone,
    seen
  ).map((q) => shuffleMcqOptions(q));

  const rcCandidates = shuffleArray(
    GRAMMAR_RC_GROUPS.map((group) => ({ id: group[0].id, group }))
  );
  const pickedRc =
    rcCandidates.find((c) => !seen.has(c.id)) ?? rcCandidates[0];
  seen.add(pickedRc.id);
  const rcQuestions = pickedRc.group.map((q) => shuffleMcqOptions(q));

  const totalGrammarCount = standaloneGrammar.length + rcQuestions.length;
  const grammar = [...standaloneGrammar, ...rcQuestions].map((q, idx) => ({
    ...q,
    title: `${q.category} (${idx + 1} of ${totalGrammarCount})`,
  }));

  // 4. Listening Comprehension (4 shuffled clips = 12 questions)
  const clipWrappers = LISTENING_CLIP_GROUPS.map((group) => ({
    id: group[0].clipId,
    group,
  }));
  const pickedClips = pickFreshShuffled(
    clipWrappers,
    SESSION_COUNTS.listeningClips,
    seen
  );
  const totalListeningCount = pickedClips.reduce(
    (s, w) => s + w.group.length,
    0
  );
  let lstCounter = 0;
  const listening = pickedClips.flatMap((w) =>
    w.group.map((q) => {
      lstCounter += 1;
      const shuffledQ = shuffleMcqOptions(q);
      return {
        ...shuffledQ,
        title: `Listening Question ${lstCounter} of ${totalListeningCount}`,
      };
    })
  );

  saveSeenIds(seen);

  return [
    ...pronunciation,
    ...repeat,
    ...openSpeaking,
    ...grammar,
    ...listening,
  ];
}
