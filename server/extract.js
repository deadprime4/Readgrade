import { chatJson, resolveModel } from './ai.js';
import { ocrPrompt } from './prompts.js';

export async function ocrImage(buffer, mime, profile, context = 'textbook page or handwritten notes') {
  const b64 = buffer.toString('base64');
  const { data, model } = await chatJson({
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: ocrPrompt(context) },
          { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } },
        ],
      },
    ],
    model: resolveModel(profile, { vision: true }),
    maxTokens: 2200,
    temperature: 0.1,
  });
  return {
    text: String(data.text ?? '').trim(),
    subject: String(data.subject ?? '').slice(0, 60),
    chapter: String(data.chapter ?? '').slice(0, 120),
    topics: (Array.isArray(data.topics) ? data.topics : []).map((t) => String(t).slice(0, 60)).slice(0, 10),
    questionNumbers: (Array.isArray(data.questionNumbers) ? data.questionNumbers : []).map((t) => String(t).slice(0, 12)).slice(0, 40),
    handwritten: !!data.handwritten,
    model,
  };
}

export async function extractPdfText(buffer, maxPages = 40) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  }).promise;
  const pages = Math.min(doc.numPages, maxPages);
  const chunks = [];
  for (let p = 1; p <= pages; p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let line = '';
    const lines = [];
    for (const item of content.items) {
      if (typeof item.str !== 'string') continue;
      line += item.str;
      if (item.hasEOL) {
        lines.push(line.trimEnd());
        line = '';
      }
    }
    if (line.trim()) lines.push(line.trimEnd());
    chunks.push(lines.join('\n'));
  }
  const totalPages = doc.numPages;
  try {
    await doc.destroy();
  } catch {
    /* ignore */
  }
  return { text: chunks.join('\n\n').trim(), pages: totalPages, truncated: totalPages > pages };
}
