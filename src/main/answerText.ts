const signs: Record<string, string> = {
  natural: '♮',
  flat: '♭',
  sharp: '♯',
  doubleflat: '𝄫',
  doublesharp: '𝄪',
  quarter: '♩',
  rightarrow: '→',
  times: '×',
}

// Some local models still write note names in TeX despite the plain-text prompt.
// Decode only familiar notation. Never interpret model output as HTML or executable markup.
function notation(text: string) {
  return text
    .replace(/\\([a-zA-Z]+)\b/g, (match, name) =>
      Object.hasOwn(signs, name) ? signs[name] : match,
    )
    .replace(/\\(?:text|mathrm|mathbf|textbf|textit|mathit)\{([^{}\n]*)\}/g, '$1')
    .replace(/\\frac\{(\d+)\}\{(\d+)\}/g, '$1/$2')
    .replace(/\^?\{([♮♭♯𝄫𝄪]+)\}|\^([♮♭♯𝄫𝄪]+)/gu, '$1$2')
    .replace(/\b([A-G])[ \t]+(?=[♮♭♯𝄫𝄪])/gu, '$1')
}

export function answerText(text: string) {
  const plain = notation(text)
  return plain
    .replace(
      /\$\$([^$]+)\$\$|\$([^$\n]+)\$|\\\((.*?)\\\)|\\\[([\s\S]*?)\\\]/g,
      (match, display, inline, round, square) => {
        const value = (display ?? inline ?? round ?? square).trim()
        // Leave prices and unsupported formulas intact.
        if (/[\\{}]/.test(value)) return match
        return /[♮♭♯𝄫𝄪♩→×]/u.test(value) || /^(?:[A-G]\d?|[mpfsz]+|\d+\/\d+|\p{L}+)$/u.test(value)
          ? value
          : match
      },
    )
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
}
