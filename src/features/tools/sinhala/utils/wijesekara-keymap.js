// Canonical Windows/macOS Sinhala Wijesekara (SLS 1134 / KBDSW09 Wij 9)
// keymap shared by the dual-target Wijesekara IME engine and the keyboard help modal.

const consonant = (unicode) =>
  Object.freeze({ type: "consonant", unicode, display: unicode });
const vowel = (unicode) =>
  Object.freeze({ type: "independent-vowel", unicode, display: unicode });
const syllable = (unicode) =>
  Object.freeze({ type: "syllable", unicode, display: unicode });
const sign = (unicode, display = `◌${unicode}`, unicodeOnly = false) =>
  Object.freeze({
    type: "dependent-sign",
    unicode,
    display,
    ...(unicodeOnly ? { unicodeOnly: true } : {}),
  });
const prebase = () =>
  Object.freeze({ type: "prebase", char: "f", unicode: "ෙ", display: "ෙ" });
const reduced = (kind, unicode, display) =>
  Object.freeze({ type: "reduced", kind, unicode, display });
const join = (mode, display) => Object.freeze({ type: "join", mode, display });
const altGrPrefix = () =>
  Object.freeze({ type: "altgr-prefix", display: "AltGr" });
const quote = (quoteType, display) =>
  Object.freeze({ type: "quote", quoteType, display });
const literal = (
  fm,
  unicode = fm,
  boundary = false,
  unicodeOnly = false,
) =>
  Object.freeze({
    type: "literal",
    fm,
    unicode,
    display: unicode,
    ...(boundary ? { boundary: true } : {}),
    ...(unicodeOnly ? { unicodeOnly: true } : {}),
  });

export const WIJESEKARA_KEYMAP = Object.freeze({
  // Row 1: Number row
  Backquote: Object.freeze({
    keyLabel: "`",
    normal: reduced("rakaransaya", "්‍ර", "◌්‍ර"),
    shift: reduced("repaya", "ර්‍", "◌ර්‍"),
    altGr: literal("`"),
    shiftAltGr: literal("~"),
  }),
  Digit1: Object.freeze({
    keyLabel: "1",
    normal: literal("1"),
    shift: literal("æ", "!"),
  }),
  Digit2: Object.freeze({
    keyLabel: "2",
    normal: literal("2"),
    shift: literal("@"),
  }),
  Digit3: Object.freeze({
    keyLabel: "3",
    normal: literal("3"),
    shift: literal("#"),
  }),
  Digit4: Object.freeze({
    keyLabel: "4",
    normal: literal("4"),
    shift: literal("$"),
  }),
  Digit5: Object.freeze({
    keyLabel: "5",
    normal: literal("5"),
    shift: literal("]", "%"),
  }),
  Digit6: Object.freeze({
    keyLabel: "6",
    normal: literal("6"),
    shift: literal("^"),
  }),
  Digit7: Object.freeze({
    keyLabel: "7",
    normal: literal("7"),
    shift: literal("&"),
  }),
  Digit8: Object.freeze({
    keyLabel: "8",
    normal: literal("8"),
    shift: literal(")", "*"),
  }),
  Digit9: Object.freeze({
    keyLabel: "9",
    normal: literal("9"),
    shift: literal("^", "(", true),
    altGr: literal("z", "‘"),
  }),
  Digit0: Object.freeze({
    keyLabel: "0",
    normal: literal("0"),
    shift: literal("&", ")", true),
    altGr: literal("Z", "’"),
  }),
  Minus: Object.freeze({
    keyLabel: "-",
    normal: literal("-"),
    shift: literal("¤", "_"),
  }),
  Equal: Object.freeze({
    keyLabel: "=",
    normal: literal("}", "="),
    shift: literal("¬", "+"),
    altGr: literal("«", "×"),
    shiftAltGr: literal("\u00ad", "÷"),
  }),

  // Row 2: QWERTY row
  KeyQ: Object.freeze({
    keyLabel: "Q",
    normal: sign("ු"),
    shift: sign("ූ"),
    altGr: sign("ෞ"),
  }),
  KeyW: Object.freeze({
    keyLabel: "W",
    normal: vowel("අ"),
    shift: vowel("උ"),
    altGr: sign("ො"),
  }),
  KeyE: Object.freeze({
    keyLabel: "E",
    normal: sign("ැ"),
    shift: sign("ෑ"),
    altGr: sign("ෛ"),
  }),
  KeyR: Object.freeze({
    keyLabel: "R",
    normal: consonant("ර"),
    shift: vowel("ඍ"),
    altGr: sign("ේ"),
  }),
  KeyT: Object.freeze({
    keyLabel: "T",
    normal: vowel("එ"),
    shift: vowel("ඔ"),
    altGr: vowel("ඒ"),
  }),
  KeyY: Object.freeze({
    keyLabel: "Y",
    normal: consonant("හ"),
    shift: consonant("ශ"),
    altGr: vowel("ඎ"),
  }),
  KeyU: Object.freeze({
    keyLabel: "U",
    normal: consonant("ම"),
    shift: consonant("ඹ"),
  }),
  KeyI: Object.freeze({
    keyLabel: "I",
    normal: consonant("ස"),
    shift: consonant("ෂ"),
  }),
  KeyO: Object.freeze({
    keyLabel: "O",
    normal: consonant("ද"),
    shift: consonant("ධ"),
    altGr: consonant("ඳ"),
  }),
  KeyP: Object.freeze({
    keyLabel: "P",
    normal: consonant("ච"),
    shift: consonant("ඡ"),
  }),
  BracketLeft: Object.freeze({
    keyLabel: "[",
    normal: consonant("ඤ"),
    shift: consonant("ඥ"),
    altGr: literal("["),
    shiftAltGr: literal("{"),
  }),
  BracketRight: Object.freeze({
    keyLabel: "]",
    normal: literal("¦", ";"),
    shift: literal("(", ":"),
    altGr: literal("]"),
    shiftAltGr: literal("}"),
  }),
  Backslash: Object.freeze({
    keyLabel: "\\",
    normal: join("virama-zwj", "්+ZWJ"),
    shift: altGrPrefix(),
    altGr: literal("\\"),
    shiftAltGr: literal("|"),
  }),

  // Row 3: ASDF row
  KeyA: Object.freeze({
    keyLabel: "A",
    normal: sign("්"),
    shift: sign("ෟ"),
    altGr: sign("ෳ", "◌ෳ", true),
  }),
  KeyS: Object.freeze({
    keyLabel: "S",
    normal: sign("ි"),
    shift: sign("ී"),
    altGr: sign("ෝ"),
  }),
  KeyD: Object.freeze({
    keyLabel: "D",
    normal: sign("ා"),
    shift: sign("ෘ"),
    altGr: sign("ෲ"),
  }),
  KeyF: Object.freeze({
    keyLabel: "F",
    normal: prebase(),
    shift: consonant("ෆ"),
    altGr: vowel("ආ"),
  }),
  KeyG: Object.freeze({
    keyLabel: "G",
    normal: consonant("ට"),
    shift: consonant("ඨ"),
    altGr: vowel("ඇ"),
  }),
  KeyH: Object.freeze({
    keyLabel: "H",
    normal: consonant("ය"),
    shift: reduced("yansaya", "්‍ය", "◌්‍ය"),
    altGr: vowel("ඈ"),
  }),
  KeyJ: Object.freeze({
    keyLabel: "J",
    normal: consonant("ව"),
    shift: syllable("ළු"),
    altGr: join("zwj", "ZWJ"),
  }),
  KeyK: Object.freeze({
    keyLabel: "K",
    normal: consonant("න"),
    shift: consonant("ණ"),
    altGr: vowel("ඓ"),
  }),
  KeyL: Object.freeze({
    keyLabel: "L",
    normal: consonant("ක"),
    shift: consonant("ඛ"),
    altGr: vowel("ඕ"),
  }),
  Semicolon: Object.freeze({
    keyLabel: ";",
    normal: consonant("ත"),
    shift: consonant("ථ"),
    altGr: vowel("ඖ"),
  }),
  Quote: Object.freeze({
    keyLabel: "'",
    normal: literal("'", "."),
    shift: literal('"', ","),
    altGr: literal("", "෴", false, true),
  }),

  // Row 4: ZXCV row
  KeyZ: Object.freeze({
    keyLabel: "Z",
    normal: quote("single", "‘’"),
    shift: quote("double", "“”"),
    altGr: vowel("ඌ"),
  }),
  KeyX: Object.freeze({
    keyLabel: "X",
    normal: sign("ං"),
    shift: sign("ඃ"),
    altGr: consonant("ඞ"),
  }),
  KeyC: Object.freeze({
    keyLabel: "C",
    normal: consonant("ජ"),
    shift: consonant("ඣ"),
    altGr: consonant("ඦ"),
  }),
  KeyV: Object.freeze({
    keyLabel: "V",
    normal: consonant("ඩ"),
    shift: consonant("ඪ"),
    altGr: consonant("ඬ"),
  }),
  KeyB: Object.freeze({
    keyLabel: "B",
    normal: vowel("ඉ"),
    shift: vowel("ඊ"),
    altGr: vowel("ඐ"),
  }),
  KeyN: Object.freeze({
    keyLabel: "N",
    normal: consonant("බ"),
    shift: consonant("භ"),
    altGr: join("zwnj", "ZWNJ"),
  }),
  KeyM: Object.freeze({
    keyLabel: "M",
    normal: consonant("ප"),
    shift: consonant("ඵ"),
  }),
  Comma: Object.freeze({
    keyLabel: ",",
    normal: consonant("ල"),
    shift: consonant("ළ"),
    altGr: vowel("ඏ"),
  }),
  Period: Object.freeze({
    keyLabel: ".",
    normal: consonant("ග"),
    shift: consonant("ඝ"),
    altGr: consonant("ඟ"),
  }),
  Slash: Object.freeze({
    keyLabel: "/",
    normal: literal("$", "/"),
    shift: literal("@", "?"),
  }),
});

const MOBILE_KEY_SPECS = [
  ["`", "Backquote", false],
  ["~", "Backquote", true],
  ["1", "Digit1", false],
  ["!", "Digit1", true],
  ["2", "Digit2", false],
  ["@", "Digit2", true],
  ["3", "Digit3", false],
  ["#", "Digit3", true],
  ["4", "Digit4", false],
  ["$", "Digit4", true],
  ["5", "Digit5", false],
  ["%", "Digit5", true],
  ["6", "Digit6", false],
  ["^", "Digit6", true],
  ["7", "Digit7", false],
  ["&", "Digit7", true],
  ["8", "Digit8", false],
  ["*", "Digit8", true],
  ["9", "Digit9", false],
  ["(", "Digit9", true],
  ["0", "Digit0", false],
  [")", "Digit0", true],
  ["-", "Minus", false],
  ["_", "Minus", true],
  ["=", "Equal", false],
  ["+", "Equal", true],
  ["q", "KeyQ", false],
  ["Q", "KeyQ", true],
  ["w", "KeyW", false],
  ["W", "KeyW", true],
  ["e", "KeyE", false],
  ["E", "KeyE", true],
  ["r", "KeyR", false],
  ["R", "KeyR", true],
  ["t", "KeyT", false],
  ["T", "KeyT", true],
  ["y", "KeyY", false],
  ["Y", "KeyY", true],
  ["u", "KeyU", false],
  ["U", "KeyU", true],
  ["i", "KeyI", false],
  ["I", "KeyI", true],
  ["o", "KeyO", false],
  ["O", "KeyO", true],
  ["p", "KeyP", false],
  ["P", "KeyP", true],
  ["[", "BracketLeft", false],
  ["{", "BracketLeft", true],
  ["]", "BracketRight", false],
  ["}", "BracketRight", true],
  ["\\", "Backslash", false],
  ["|", "Backslash", true],
  ["a", "KeyA", false],
  ["A", "KeyA", true],
  ["s", "KeyS", false],
  ["S", "KeyS", true],
  ["d", "KeyD", false],
  ["D", "KeyD", true],
  ["f", "KeyF", false],
  ["F", "KeyF", true],
  ["g", "KeyG", false],
  ["G", "KeyG", true],
  ["h", "KeyH", false],
  ["H", "KeyH", true],
  ["j", "KeyJ", false],
  ["J", "KeyJ", true],
  ["k", "KeyK", false],
  ["K", "KeyK", true],
  ["l", "KeyL", false],
  ["L", "KeyL", true],
  [";", "Semicolon", false],
  [":", "Semicolon", true],
  ["'", "Quote", false],
  ['"', "Quote", true],
  ["z", "KeyZ", false],
  ["Z", "KeyZ", true],
  ["x", "KeyX", false],
  ["X", "KeyX", true],
  ["c", "KeyC", false],
  ["C", "KeyC", true],
  ["v", "KeyV", false],
  ["V", "KeyV", true],
  ["b", "KeyB", false],
  ["B", "KeyB", true],
  ["n", "KeyN", false],
  ["N", "KeyN", true],
  ["m", "KeyM", false],
  ["M", "KeyM", true],
  [",", "Comma", false],
  ["<", "Comma", true],
  [".", "Period", false],
  [">", "Period", true],
  ["/", "Slash", false],
  ["?", "Slash", true],
];

export const MOBILE_CHAR_TO_KEY_SPEC = new Map(
  MOBILE_KEY_SPECS.map(([char, code, shiftKey]) => [
    char,
    Object.freeze({ code, shiftKey }),
  ]),
);

// Ordered physical rows for the read-only keyboard layout diagram in the help modal.
export const WIJESEKARA_KEYBOARD_ROWS = Object.freeze([
  Object.freeze([
    "Backquote",
    "Digit1",
    "Digit2",
    "Digit3",
    "Digit4",
    "Digit5",
    "Digit6",
    "Digit7",
    "Digit8",
    "Digit9",
    "Digit0",
    "Minus",
    "Equal",
  ]),
  Object.freeze([
    "KeyQ",
    "KeyW",
    "KeyE",
    "KeyR",
    "KeyT",
    "KeyY",
    "KeyU",
    "KeyI",
    "KeyO",
    "KeyP",
    "BracketLeft",
    "BracketRight",
    "Backslash",
  ]),
  Object.freeze([
    "KeyA",
    "KeyS",
    "KeyD",
    "KeyF",
    "KeyG",
    "KeyH",
    "KeyJ",
    "KeyK",
    "KeyL",
    "Semicolon",
    "Quote",
  ]),
  Object.freeze([
    "KeyZ",
    "KeyX",
    "KeyC",
    "KeyV",
    "KeyB",
    "KeyN",
    "KeyM",
    "Comma",
    "Period",
    "Slash",
  ]),
]);

// Reverse lookup from single Sinhala consonant to primary Wijesekara key label
// so help tables can derive keystrokes directly from conjunct definitions.
export const CONSONANT_KEY_LABELS = Object.freeze(
  Object.fromEntries(
    Object.entries(WIJESEKARA_KEYMAP).flatMap(([, entry]) => {
      const pairs = [];
      if (entry.normal?.type === "consonant") {
        pairs.push([entry.normal.unicode, [entry.keyLabel.toLowerCase()]]);
      }
      if (entry.shift?.type === "consonant") {
        pairs.push([entry.shift.unicode, ["Shift", entry.keyLabel]]);
      }
      if (entry.altGr?.type === "consonant") {
        pairs.push([
          entry.altGr.unicode,
          ["AltGr", entry.keyLabel.toLowerCase()],
        ]);
      }
      return pairs;
    }),
  ),
);
