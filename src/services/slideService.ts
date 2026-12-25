import { db } from './firebase';
import { doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import type { RichSlide } from '../data/richSlides';

const firebaseAvailable = (): boolean => {
  try {
    return !!db && !!import.meta.env.VITE_FIREBASE_PROJECT_ID;
  } catch {
    return false;
  }
};

const cleanForFirestore = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const safeSetLocalSlides = (key: string, slides: RichSlide[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(slides));
  } catch (e) {
    console.warn('Failed to cache custom slides locally', e);
  }
};

const safeGetLocalSlides = (key: string): RichSlide[] | null => {
  try {
    const local = localStorage.getItem(key);
    if (!local) return null;
    const parsed: unknown = JSON.parse(local);
    return Array.isArray(parsed) ? (parsed as RichSlide[]) : null;
  } catch (e) {
    console.warn('Failed to read local custom slides cache', e);
    return null;
  }
};

export const saveCustomSlides = async (gradeId: string, unitNo: number, slides: RichSlide[]) => {
  try {
    const key = `custom_slides_${gradeId}_${unitNo}`;
    const cleanedSlides = cleanForFirestore(slides);
    safeSetLocalSlides(key, cleanedSlides);

    if (firebaseAvailable()) {
      const ref = doc(db, 'custom_slides', `${gradeId}_${unitNo}`);
      await setDoc(ref, cleanForFirestore({ gradeId, unitNo, slides: cleanedSlides, updatedAt: Date.now() }));
    }
    return true;
  } catch (e) {
    console.error('Failed to save custom slides', e);
    return false;
  }
};

export const deleteCustomSlides = async (gradeId: string, unitNo: number) => {
  try {
    const key = `custom_slides_${gradeId}_${unitNo}`;
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore local storage restriction
    }

    if (firebaseAvailable()) {
      const ref = doc(db, 'custom_slides', `${gradeId}_${unitNo}`);
      await deleteDoc(ref);
    }
    return true;
  } catch (e) {
    console.error('Failed to delete custom slides', e);
    return false;
  }
};

export const fetchCustomSlides = async (gradeId: string, unitNo: number): Promise<RichSlide[] | null> => {
  const key = `custom_slides_${gradeId}_${unitNo}`;
  try {
    if (firebaseAvailable()) {
      const ref = doc(db, 'custom_slides', `${gradeId}_${unitNo}`);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data?.slides)) {
          safeSetLocalSlides(key, data.slides as RichSlide[]);
          return data.slides as RichSlide[];
        }
      }
    }
  } catch (e) {
    console.warn('Failed to fetch custom slides from Firebase', e);
  }
  // Fallback to local storage (safe in private mode / corrupt cache)
  return safeGetLocalSlides(key);
};

const extractLeadingEmoji = (str: string): { emoji: string | null; cleanStr: string } => {
  const match = str.match(/^([\uD800-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF]|[\u2300-\u25FF]|[\u2B50]|\p{Emoji_Presentation})/u);
  if (match) {
    const emoji = match[0];
    let cleanStr = str.substring(emoji.length).trim();
    cleanStr = cleanStr.replace(/^[:\-\s|]+/, '').trim();
    return { emoji, cleanStr };
  }
  return { emoji: null, cleanStr: str };
};

export const parseMarkdownToSlides = (md: string): RichSlide[] => {
  const slides: RichSlide[] = [];
  
  let sections: string[] = [];
  const hasThreeDashes = /(?:^|\n)---(?:\n|$)/.test(md);
  
  if (hasThreeDashes) {
    sections = md.split(/(?:^|\n)---(?:\n|$)/);
  } else {
    // If no "---", check if there are multiple H1 headers (# ) to split by
    const h1Count = (md.match(/(?:^|\n)#\s/g) || []).length;
    if (h1Count > 1) {
      sections = md.split(/(?=(?:^|\n)#\s)/);
    } else {
      // Check if there are multiple H2 headers (## ) to split by
      const h2Count = (md.match(/(?:^|\n)##\s/g) || []).length;
      if (h2Count > 1) {
        sections = md.split(/(?=(?:^|\n)##\s)/);
      } else {
        sections = [md];
      }
    }
  }
  
  sections.forEach((sec) => {
    const cleanSec = sec.trim();
    if (!cleanSec) return;

    const lines = cleanSec.split('\n');
    let title = '';
    let emoji = '';
    let theme: 'blue' | 'green' | 'orange' | 'purple' | 'pink' | 'yellow' | 'red' = 'blue';
    let layout: 'standard' | 'split' | 'cover' | 'quote' | 'comparison' = 'standard';
    let image = '';
    let imageCaption = '';
    let learnerSummary = '';
    let callout: { type: 'tip' | 'warn' | 'fun' | 'quote'; text: string } | undefined = undefined;
    let body = '';
    const bullets: { text: string }[] = [];
    let isCodeBlock = false;
    const codeContent: string[] = [];
    let codeLang = 'python';

    const parseHeader = (rawTitle: string): string => {
      let clean = rawTitle.replace(/^(?:slide|สไลด์)\s*\d+[:\s-]*/i, '').trim();
      clean = clean.replace(/^\d+[:\s.-]+\s*/, '').trim();
      const emojiRes = extractLeadingEmoji(clean);
      if (emojiRes.emoji) {
        if (!emoji) emoji = emojiRes.emoji;
        return emojiRes.cleanStr;
      }
      return clean;
    };

    lines.forEach((line) => {
      const trimmed = line.trim();

      // Handle code blocks
      if (trimmed.startsWith('```')) {
        if (isCodeBlock) {
          isCodeBlock = false;
        } else {
          isCodeBlock = true;
          codeLang = trimmed.slice(3).trim() || 'python';
        }
        return;
      }

      if (isCodeBlock) {
        codeContent.push(line); // Keep spaces for code
        return;
      }

      if (trimmed.startsWith('# ')) {
        title = parseHeader(trimmed.slice(2).trim());
      } else if (trimmed.startsWith('## ')) {
        if (!title) {
          title = parseHeader(trimmed.slice(3).trim());
        } else {
          // If we already have a title, treat as regular line
          if (!body) body = trimmed;
          else body += '\n' + trimmed;
        }
      } else if (trimmed.startsWith('emoji:')) {
        emoji = trimmed.slice(6).trim();
      } else if (trimmed.startsWith('theme:')) {
        const val = trimmed.slice(6).trim();
        if (['blue', 'green', 'orange', 'purple', 'pink', 'yellow', 'red'].includes(val)) {
          theme = val as 'blue' | 'green' | 'orange' | 'purple' | 'pink' | 'yellow' | 'red';
        }
      } else if (trimmed.startsWith('layout:')) {
        const val = trimmed.slice(7).trim();
        if (['standard', 'split', 'cover', 'quote', 'comparison'].includes(val)) {
          layout = val as 'standard' | 'split' | 'cover' | 'quote' | 'comparison';
        }
      } else if (trimmed.startsWith('image:')) {
        image = trimmed.slice(6).trim();
      } else if (trimmed.startsWith('imageCaption:')) {
        imageCaption = trimmed.slice(13).trim();
      } else if (trimmed.startsWith('learnerSummary:')) {
        learnerSummary = trimmed.slice(15).trim();
      } else if (trimmed.startsWith('callout:')) {
        const val = trimmed.slice(8).trim();
        const parts = val.split('|');
        if (parts.length >= 2) {
          const type = parts[0].trim().toLowerCase() as 'tip' | 'warn' | 'fun' | 'quote';
          const text = parts.slice(1).join('|').trim();
          callout = { type: ['tip', 'warn', 'fun', 'quote'].includes(type) ? type : 'tip', text };
        } else {
          callout = { type: 'tip', text: val };
        }
      } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        bullets.push({ text: trimmed.slice(2).trim() });
      } else if (trimmed) {
        if (!body) body = trimmed;
        else body += '\n' + trimmed;
      }
    });

    if (title || body || codeContent.length > 0) {
      const slide: RichSlide = {
        title: title || 'สไลด์ใหม่',
        ...(emoji ? { emoji } : {}),
        ...(theme ? { theme } : {}),
        ...(layout ? { layout } : {}),
        ...(image ? { image } : {}),
        ...(imageCaption ? { imageCaption } : {}),
        ...(learnerSummary ? { learnerSummary } : {}),
        ...(callout ? { callout } : {}),
        ...(body ? { body } : {}),
        ...(bullets.length ? { bullets } : {}),
      };

      if (codeContent.length > 0) {
        slide.code = {
          lang: codeLang,
          content: codeContent.join('\n'),
        };
      }

      slides.push(slide);
    }
  });

  return slides;
};

export const slidesToMarkdown = (slides: RichSlide[]): string => {
  return slides.map((slide) => {
    let md = `# ${slide.title}\n`;
    if (slide.emoji) md += `emoji: ${slide.emoji}\n`;
    if (slide.theme) md += `theme: ${slide.theme}\n`;
    if (slide.layout) md += `layout: ${slide.layout}\n`;
    if (slide.image) md += `image: ${slide.image}\n`;
    if (slide.imageCaption) md += `imageCaption: ${slide.imageCaption}\n`;
    if (slide.learnerSummary) md += `learnerSummary: ${slide.learnerSummary}\n`;
    if (slide.callout) md += `callout: ${slide.callout.type} | ${slide.callout.text}\n`;
    md += `\n`;
    if (slide.body) md += `${slide.body}\n\n`;
    if (slide.bullets) {
      slide.bullets.forEach((b) => {
        md += `- ${b.text}\n`;
      });
      md += `\n`;
    }
    if (slide.code) {
      md += `\`\`\`${slide.code.lang || 'python'}\n`;
      md += `${slide.code.content}\n`;
      md += `\`\`\`\n\n`;
    }
    return md;
  }).join('---\n');
};
