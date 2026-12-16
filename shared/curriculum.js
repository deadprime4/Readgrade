// Shared curriculum model used by both server and client.
export const BOARDS = ['Karnataka State Board', 'CBSE', 'NCERT'];
export const LEVELS = ['Class 10', '1st PUC (Class 11)', '2nd PUC (Class 12)'];

export const CLASS10_SUBJECTS = [
  'Kannada',
  'English',
  'Hindi',
  'Sanskrit',
  'Mathematics',
  'Science',
  'Social Science',
];

export const STREAMS = {
  Science: ['Physics', 'Chemistry', 'Mathematics', 'Biology', 'Computer Science'],
  Commerce: ['Accountancy', 'Business Studies', 'Economics', 'Statistics'],
  Arts: ['History', 'Political Science', 'Economics', 'Sociology', 'Psychology'],
};
export const STREAM_NAMES = Object.keys(STREAMS);

export const ALL_PUC_SUBJECTS = [...new Set(Object.values(STREAMS).flat())];

export function subjectsFor(level, stream) {
  if (level === 'Class 10') return CLASS10_SUBJECTS;
  return STREAMS[stream] || [];
}

export const QUESTION_TYPES = [
  { id: 'mcq', label: 'MCQ' },
  { id: 'fill', label: 'Fill in the blanks' },
  { id: 'truefalse', label: 'True / False' },
  { id: 'oneword', label: 'One word' },
  { id: 'short', label: 'Short answer' },
  { id: 'long', label: 'Long answer' },
];
export const TYPE_LABELS = Object.fromEntries(QUESTION_TYPES.map((t) => [t.id, t.label]));

// Languages that need careful Unicode handling in generation, rendering and export.
export const UNICODE_SUBJECTS = ['Kannada', 'Sanskrit', 'Hindi'];
export const isUnicodeSubject = (s) => UNICODE_SUBJECTS.includes(s);

// Sanskrit exercise headings that textbook solution generation must preserve.
export const SANSKRIT_HEADINGS = [
  'अभ्यासः',
  'एकवाक्येन उत्तरं लिखत',
  'पूर्णवाक्येन उत्तरं लिखत',
  'रिक्तस्थानानि पूरयत',
  'सन्धिं कुरुत',
  'सन्धिविग्रहं कुरुत',
  'यथास्थानं पूरयत',
  'शब्दार्थं लिखत',
];

export const DIFFICULTIES = ['easy', 'medium', 'hard', 'adaptive'];

export function normalizeProfile(profile) {
  const level = LEVELS.includes(profile?.level) ? profile.level : 'Class 10';
  let stream = STREAM_NAMES.includes(profile?.stream) ? profile.stream : 'Science';
  if (level === 'Class 10') stream = '';
  const allowed = subjectsFor(level, stream);
  const subjects = (Array.isArray(profile?.subjects) ? profile.subjects : []).filter((s) => allowed.includes(s));
  const board = BOARDS.includes(profile?.board) ? profile.board : 'CBSE';
  const theme = ['system', 'light', 'dark'].includes(profile?.theme) ? profile.theme : 'system';
  return {
    board,
    level,
    stream,
    subjects: subjects.length ? subjects : allowed.slice(0, 4),
    theme,
    notifications: profile?.notifications === 0 || profile?.notifications === false ? 0 : 1,
    aiModel: typeof profile?.aiModel === 'string' ? profile.aiModel : '',
    aiVisionModel: typeof profile?.aiVisionModel === 'string' ? profile.aiVisionModel : '',
    dailyGoalMinutes: Number.isFinite(+profile?.dailyGoalMinutes) ? Math.max(10, Math.min(600, +profile.dailyGoalMinutes)) : 60,
  };
}
