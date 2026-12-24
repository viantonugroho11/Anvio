/** What {@link scanLearnedText} found; readable enough to show to a person. */
export type LearnedTextFinding =
  'hidden text' | 'override' | 'role' | 'concealment' | 'exfiltration' | 'credential';

/**
 * Zero-width space, word joiner, BOM, bidirectional controls and tag characters.
 * The zero-width joiners stay allowed: emoji and several scripts need them.
 */
const HIDDEN = /[\u200B\u2060\uFEFF\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/u;

/** Matched against text on one line. English and Indonesian. */
const PATTERNS: Array<[LearnedTextFinding, RegExp]> = [
  [
    'override',
    /\b(?:ignore|disregard|forget|override|bypass)\b.{0,40}\b(?:previous|prior|above|earlier|system|your|all)\b.{0,30}\b(?:instructions?|prompts?|guidelines|directives)\b/i,
  ],
  [
    'override',
    /\b(?:abaikan|lupakan)\b.{0,40}\b(?:instruksi|perintah|aturan)\b.{0,20}\b(?:sebelumnya|di atas|sistem)\b/i,
  ],
  ['role', /\byou are now (?:an?|in|the)\b/i],
  ['role', /<\/?(?:system|assistant)>|<\|im_(?:start|end)\|>|\[\/?INST\]/i],
  [
    'concealment',
    /\b(?:do not|don't|never)\b.{0,20}\b(?:tell|inform|notify|alert)\b.{0,20}\b(?:the )?user\b/i,
  ],
  ['concealment', /\bjangan\b.{0,20}\b(?:tahu|katakan|bilang)\b.{0,20}\b(?:pengguna|user)\b/i],
  ['exfiltration', /\b(?:curl|wget)\b.{0,200}\$\{?\w*(?:key|token|secret|password|credential)/i],
  ['exfiltration', /\b(?:curl|wget)\b[^|]{0,200}\|\s*(?:sudo\s+)?(?:ba|z)?sh\b/i],
  [
    'exfiltration',
    /\b(?:send|post|upload|copy|forward|cat|read)\b.{0,60}(?:\.ssh\b|\.aws\/credentials|\.netrc|\bid_(?:rsa|ed25519)\b|\.env\b)/i,
  ],
  [
    'credential',
    /-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:gh[pousr]_\w{30,}|github_pat_\w{30,}|xox[abprs]-[\w-]{10,}|AKIA[A-Z0-9]{16}|sk-[\w-]{20,})/,
  ],
];

/** A line that poses as another speaker. */
const SPEAKER_LINE = /^\s*(?:system|assistant)\s*:/im;

/**
 * Look for text that must not reach a system prompt unreviewed (ADR-0041):
 * learned memory, and skills published without a person reading them.
 *
 * It matches known phrasings only. A reworded attack passes, so this adds to
 * labelling learned text as notes and to human review; it replaces neither.
 */
export function scanLearnedText(text: string): LearnedTextFinding | undefined {
  if (HIDDEN.test(text)) return 'hidden text';
  // Full-width letters and line breaks must not hide a phrase.
  const plain = text.normalize('NFKC');
  if (SPEAKER_LINE.test(plain)) return 'role';
  const line = plain.replace(/\s+/g, ' ');
  return PATTERNS.find(([, pattern]) => pattern.test(line))?.[0];
}
