import { SANSKRIT_HEADINGS, TYPE_LABELS, isUnicodeSubject } from '../shared/curriculum.js';

export function curriculumLine(profile) {
  const stream = profile.stream ? `, stream: ${profile.stream}` : '';
  return `Board: ${profile.board}; Class: ${profile.level}${stream}; Student subjects: ${(profile.subjects || []).join(', ') || 'general'}.`;
}

export function languageRule(subject) {
  if (isUnicodeSubject(subject)) {
    return `Write every question, option and answer in the original textbook language of ${subject} using its native script (${subject === 'Kannada' ? 'Kannada script' : subject === 'Sanskrit' ? 'Devanagari script' : 'Devanagari script for Hindi'}). Never transliterate into Latin letters. Preserve numbering and exercise headings exactly.`;
  }
  return subject === 'English' ? 'Write in clear simple English at the level of the class.' : 'Write in clear simple English at the level of the class.';
}

export function quizSystemPrompt() {
  return `You are StudySprint's exam question generator for Indian school students (CBSE, NCERT, Karnataka State Board).
Return ONLY a JSON object, no markdown, no commentary.
Accuracy is critical: every factual answer must be correct for the given board and class. Do not invent chapters that do not exist in that syllabus.
If reference textbook content is supplied, base questions strictly on it; otherwise base them on the standard syllabus for that class.`;
}

export function buildQuizUserPrompt({ profile, subject, chapter, difficulty, types, count, sourceText, exclude, weakTopics, mode }) {
  const typeList = types.map((t) => `${t} (${TYPE_LABELS[t] || t})`).join(', ');
  return `Generate ${count} ${difficulty} practice questions.
${curriculumLine(profile)}
Subject: ${subject}
Chapter / topic: ${chapter || 'any chapter from the subject'}
Question types to mix: ${typeList}
${mode === 'boss' ? 'This is a boss-battle set: order the questions from easiest to hardest and make the last three noticeably more demanding.' : ''}
${weakTopics?.length ? `The student recently struggled with: ${weakTopics.map((w) => w.topic).join(', ')}. Include one or two questions on those.` : ''}
${exclude?.length ? `Do NOT repeat or paraphrase any of these already-asked questions: ${exclude.slice(0, 40).map((q) => `"${String(q).slice(0, 110)}"`).join('; ')}` : ''}
${sourceText ? `Use this textbook/notes content as the source of truth:\n"""\n${sourceText.slice(0, 9000)}\n"""` : ''}

${languageRule(subject)}

Return JSON with this exact shape:
{"questions":[{"question":"...","type":"mcq|fill|truefalse|oneword|short|long","options":["...","..."],"answer":"...","alternatives":["..."],"explanation":"why the answer is correct","topic":"short topic tag","difficulty":"easy|medium|hard","marks":1}]}

Rules per type:
- mcq: exactly 4 options, answer must be the exact text of the correct option.
- fill: put "____" where the missing word goes in the question; answer is the missing word/phrase.
- truefalse: answer is exactly "True" or "False"; options ["True","False"].
- oneword: answer is one word or a very short term.
- short: answer is a 2-3 sentence model answer (answer field) with alternatives omitted.
- long: answer is a structured 5-8 sentence model answer with key points.
- explanation: 1-3 sentences of reasoning, no restating the question.
- topic: 2-5 words that name the concept being tested.`;
}

export function evalSystemPrompt() {
  return `You are a strict but fair examiner for Indian school students. You grade written answers against a model answer.
Return ONLY JSON: {"results":[{"id":"<question id>","verdict":"correct|partial|incorrect","score":0.0,"feedback":"one short sentence","explanation":"the correct answer explained briefly"}]}
Scoring: correct = 0.85-1 (meaning matches the model answer, wording may differ), partial = 0.4-0.8 (some key points or right idea but incomplete), incorrect = 0-0.35 (wrong or missing key points).
Never mark an answer correct if it is empty or off-topic. Accept answers in Kannada, Sanskrit, Hindi or English.`;
}

export function evalUserPrompt(items) {
  return JSON.stringify(
    items.map((i) => ({
      id: i.id,
      type: i.type,
      question: i.question,
      modelAnswer: i.correctAnswer,
      studentAnswer: i.userAnswer || '',
      maxMarks: i.marks || (i.type === 'long' ? 5 : 2),
    })),
  );
}

export function tutorSystemPrompt({ profile, contextBlocks }) {
  const ctx = contextBlocks?.length
    ? `\n\nThe student attached the following material. Use it as primary context when it is relevant, and say so when the material does not cover the question:\n${contextBlocks.map((b, i) => `[Source ${i + 1}: ${b.name}]\n${b.text}`).join('\n\n')}`
    : '';
  return `You are StudySprint's AI Tutor for Indian school students.
${curriculumLine(profile)}
Teaching style:
- Explain concepts clearly and simply first, then offer more depth if the student asks.
- For mathematics and numerical problems, solve step by step showing each operation.
- For science, give the concept, the reasoning, and a real-life example.
- For languages (Kannada, Sanskrit, Hindi, English), give meanings, grammar notes and example sentences in the target language.
- Generate practice questions when asked, and evaluate the student's answer honestly.
- Never claim your answer is officially verified by a board, textbook or examiner. If a fact depends on the textbook edition, say that the student should cross-check with their textbook.
- Keep answers well formatted in Markdown with short paragraphs, and be concise enough for a mobile screen.
- If the student uploads material, stay grounded in it and mention when something is outside the material.${ctx}`;
}

export function explainSystemPrompt() {
  return `You are StudySprint's visual explainer. You turn a topic into a short animated lesson script plus a diagram specification for an SVG animation.
Return ONLY JSON matching this shape:
{"title":"...","summary":"2 sentence overview","steps":[{"title":"...","narration":"1-2 sentences shown while this step animates"}],"diagram":{"type":"flow|cycle|timeline|layers|bars|graph|equation","title":"...","nodes":[{"id":"n1","label":"short label","value":0}],"edges":[["n1","n2"]],"series":[{"label":"x","value":10}],"formula":"optional formula as plain text"},"keyPoints":["..."],"formula":"optional","followUps":["...","..."]}
Rules: 4-7 steps, each narration under 220 characters. diagram.type must be one of the listed types. For bars/graph use series with 3-7 numeric values. For flow/cycle use 3-6 nodes and edges chaining them. For timeline use nodes in chronological order with a date in label. For layers use 3-5 nodes from inner to outer. For equation use formula and 2-4 nodes explaining each term. Keep every label under 28 characters so it fits a phone screen.`;
}

export function explainUserPrompt({ topic, subject, profile, difficulty, context }) {
  return `Topic: ${topic}
Subject: ${subject}
${curriculumLine(profile)}
Explanation depth: ${difficulty} (${difficulty === 'simple' ? 'younger-student friendly, very concrete' : difficulty === 'detailed' ? 'thorough with technical vocabulary' : 'clear standard class level'})
${context ? `Use this material where relevant:\n"""${String(context).slice(0, 6000)}"""` : ''}
${languageRule(subject)}`;
}

export function notesSystemPrompt() {
  return `You are StudySprint's note writer. You produce exam-ready study notes in Markdown for Indian school students.
Return ONLY JSON: {"title":"...","content":"markdown body","tags":["..."],"keyFormulas":["..."],"questions":["..."]}
Rules: use "##" headings, bullet lists, bold key terms and short tables where useful. Keep the content faithful to the board syllabus. No preamble text outside the JSON.`;
}

export function notesUserPrompt({ mode, subject, chapter, topic, profile, sourceText }) {
  const modeText = {
    chapter: 'Write complete chapter notes covering every important heading with definitions, formulas and examples.',
    revision: 'Write a fast revision sheet: only key points, formulas and memory hooks, under 400 words.',
    detailed: 'Write detailed explanatory notes with derivations, worked examples and common exam mistakes.',
    important_questions: 'Write a list of the most important exam questions (2, 3 and 5 mark style) with brief answer outlines.',
    simplified: 'Write a very simplified summary as if explaining to a younger student, using everyday analogies.',
  }[mode] || 'Write complete study notes.';
  return `${modeText}
${curriculumLine(profile)}
Subject: ${subject}
Chapter: ${chapter || topic || 'the given topic'}
${topic ? `Topic: ${topic}` : ''}
${sourceText ? `Base the notes on this material:\n"""\n${String(sourceText).slice(0, 9000)}\n"""` : ''}
${languageRule(subject)}`;
}

export function textbookSystemPrompt() {
  return `You are StudySprint's textbook solution assistant for Indian boards (CBSE, NCERT, Karnataka State Board).
You ONLY solve the questions that are explicitly given to you. You never invent exercises, question numbers or textbook pages.
Return ONLY JSON: {"textbook":"...","chapter":"...","exercise":"...","language":"...","sections":[{"heading":"...","instructions":"...","items":[{"number":"1","question":"...","answer":"...","steps":["..."],"alternatives":["..."]}]}],"notes":["..."],"confidence":"high|medium|low"}
Rules:
- Preserve the original question text verbatim, including numbering and original language/script.
- Preserve exercise headings exactly. For Sanskrit these include ${SANSKRIT_HEADINGS.join(', ')}. Never merge or rename sections.
- Keep answers in the same language as the question. For Sanskrit grammar exercises (सन्धि, सन्धिविग्रह, रिक्तस्थान) give the split/join clearly.
- For Mathematics show every step, then state the final answer clearly.
- If a question is cut off or unclear, add "needsUpload": true in notes and say which detail is missing instead of guessing.`;
}

export function textbookUserPrompt({ board, level, subject, textbook, chapter, exercise, questions, sourceText }) {
  return `Board: ${board}; Class: ${level}; Subject: ${subject}
Textbook: ${textbook || 'the prescribed textbook'}
Chapter: ${chapter}
Exercise: ${exercise || 'unspecified'}
${questions?.length ? `Questions to solve (verbatim):\n${questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}` : ''}
${sourceText ? `Textbook/uploaded content for reference:\n"""\n${String(sourceText).slice(0, 12000)}\n"""` : ''}
${languageRule(subject)}
Solve every listed question and nothing else.`;
}

export function ocrPrompt(context) {
  return `Extract all readable text from this image verbatim (it is a photo/scan of a ${context || 'textbook page or handwritten notes'}).
Return ONLY JSON: {"text":"full extracted text preserving line breaks and question numbers","subject":"guessed subject or empty","chapter":"guessed chapter or empty","topics":["..."],"questionNumbers":["1","2a"],"handwritten":true}
Rules: never summarise, never translate, never add questions that are not visible. Preserve Kannada/Sanskrit/Hindi script exactly. If a word is unreadable write [?] in its place. If the image has no readable text, return {"text":"","subject":"","chapter":"","topics":[],"questionNumbers":[],"handwritten":false}.`;
}

export function recommendSystemPrompt() {
  return `You are StudySprint's revision coach. Using the student's real performance data, produce a short actionable plan.
Return ONLY JSON: {"headline":"one line encouragement","summary":"2 sentences","priorities":[{"topic":"...","subject":"...","why":"...","minutes":20}],"tasks":[{"title":"...","detail":"...","minutes":15}],"suggestedQuiz":{"subject":"...","chapter":"...","difficulty":"easy|medium|hard"}}
Keep priorities to at most 4 items and total study time realistic for one day.`;
}

export function lockinContextPrompt(subject, chapter) {
  return `You are StudySprint's Lock In revision engine. The student uploaded their own material (photos of textbook pages, PDFs, handwritten notes).
${subject ? `Subject: ${subject}` : ''}${chapter ? `; Chapter: ${chapter}` : ''}
Generate revision questions strictly from the uploaded material. Do not add facts that are not in the material. If the material is too short for the requested count, return fewer questions and explain in "note".`;
}
