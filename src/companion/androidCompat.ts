/**
 * Unwraps CSS `@layer` blocks (`@layer theme { ... }`, `@layer base { ... }`,
 * `@layer utilities { ... }`, etc.) in production bundles while keeping their
 * exact source order intact.
 *
 * Why: Android 10 (WebView 74–83) and un-updated Android 11 (WebView 83–98)
 * predate CSS Cascade Layers (Chrome 99) and discard entire `@layer { ... }`
 * blocks, whereas Android 12–16 (WebView 99–135+) support both unwrapped
 * rules and `@layer` identically when source order is preserved.
 */
export function unwrapCssLayers(css: string): string {
  let out = '';
  let i = 0;
  const len = css.length;

  while (i < len) {
    // Preserve comments verbatim
    if (css[i] === '/' && css[i + 1] === '*') {
      const closeIdx = css.indexOf('*/', i + 2);
      if (closeIdx === -1) {
        out += css.slice(i);
        break;
      }
      out += css.slice(i, closeIdx + 2);
      i = closeIdx + 2;
      continue;
    }

    // Preserve quoted strings verbatim
    if (css[i] === '"' || css[i] === "'") {
      const quote = css[i];
      let j = i + 1;
      while (j < len) {
        if (css[j] === '\\') {
          j += 2;
          continue;
        }
        if (css[j] === quote) {
          j += 1;
          break;
        }
        j += 1;
      }
      out += css.slice(i, j);
      i = j;
      continue;
    }

    // Detect `@layer ...;` or `@layer ... { ... }`
    if (
      css.startsWith('@layer', i) &&
      (i + 6 >= len || /\s/.test(css[i + 6]))
    ) {
      let cursor = i + 6;
      let quote: string | null = null;
      let foundSemi = false;
      let foundBrace = false;

      while (cursor < len) {
        const ch = css[cursor];
        if (quote) {
          if (ch === '\\') {
            cursor += 2;
            continue;
          }
          if (ch === quote) quote = null;
          cursor += 1;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          cursor += 1;
          continue;
        }
        if (ch === ';') {
          foundSemi = true;
          cursor += 1;
          break;
        }
        if (ch === '{') {
          foundBrace = true;
          break;
        }
        cursor += 1;
      }

      if (foundSemi) {
        // Drop layer order declaration such as `@layer theme, base, utilities;`
        i = cursor;
        continue;
      }

      if (foundBrace) {
        const blockStart = cursor + 1;
        let depth = 1;
        let p = blockStart;
        let blockQuote: string | null = null;

        while (p < len && depth > 0) {
          const ch = css[p];
          if (blockQuote) {
            if (ch === '\\') {
              p += 2;
              continue;
            }
            if (ch === blockQuote) blockQuote = null;
            p += 1;
            continue;
          }
          if (ch === '/' && css[p + 1] === '*') {
            const cEnd = css.indexOf('*/', p + 2);
            p = cEnd === -1 ? len : cEnd + 2;
            continue;
          }
          if (ch === '"' || ch === "'") {
            blockQuote = ch;
            p += 1;
            continue;
          }
          if (ch === '{') {
            depth += 1;
          } else if (ch === '}') {
            depth -= 1;
            if (depth === 0) break;
          }
          p += 1;
        }

        if (depth === 0) {
          const inner = css.slice(blockStart, p);
          out += unwrapCssLayers(inner);
          i = p + 1;
          continue;
        }
      }
    }

    out += css[i];
    i += 1;
  }

  return out;
}
