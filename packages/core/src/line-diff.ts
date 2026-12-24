/** Above this many line pairs, lines are only compared by position. */
const MAX_PAIRS = 4_000_000;

/**
 * Small line-oriented diff for a chat surface or terminal: changed lines, with one
 * unchanged line around them and `…` where more was left out.
 */
export function lineDiff(before: string, after: string): string {
  if (before === after) return '';
  // The newline that ends both texts is not a line of its own.
  const end = before.endsWith('\n') && after.endsWith('\n') ? -1 : undefined;
  const lines = compareLines(toLines(before.slice(0, end)), toLines(after.slice(0, end)));
  const shown = lines.map((_, i) =>
    [lines[i - 1], lines[i], lines[i + 1]].some((l) => l && !l.startsWith('  ')),
  );
  const out: string[] = [];
  lines.forEach((line, i) => {
    if (!shown[i]) return;
    if (out.length > 0 && !shown[i - 1]) out.push('…');
    out.push(line);
  });
  return out.join('\n');
}

function toLines(text: string): string[] {
  return text === '' ? [] : text.split('\n');
}

/** Every line of both texts, prefixed with `- `, `+ ` or two spaces. */
function compareLines(a: string[], b: string[]): string[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const same = (lines: string[]) => lines.map((line) => `  ${line}`);
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);
  const middle =
    midA.length * midB.length > MAX_PAIRS ? byPosition(midA, midB) : byCommonLines(midA, midB);
  return [...same(a.slice(0, start)), ...middle, ...same(a.slice(endA))];
}

function byPosition(a: string[], b: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === b[i]) out.push(`  ${a[i]}`);
    else {
      if (i < a.length) out.push(`- ${a[i]}`);
      if (i < b.length) out.push(`+ ${b[i]}`);
    }
  }
  return out;
}

function byCommonLines(a: string[], b: string[]): string[] {
  // common[i][j]: most lines that a[i…] and b[j…] have in common, in order.
  const common = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i]![j] =
        a[i] === b[j]
          ? common[i + 1]![j + 1]! + 1
          : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(`  ${a[i]}`);
      i++;
      j++;
    } else if (i < a.length && (j === b.length || common[i + 1]![j]! >= common[i]![j + 1]!)) {
      out.push(`- ${a[i++]}`);
    } else {
      out.push(`+ ${b[j++]}`);
    }
  }
  return out;
}
