// Aligned with NIST SP 800-63B / OWASP: 8-64 chars, passphrase-friendly,
// paired with weak/leaked pattern checks, personal-info blocking, and diversity floor.
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const REPEATED_CHUNK_RE = /^(.{1,4})\1+$/u;
const LONG_SAME_RUN_RE = /(.)\1{4,}/u;
const NON_ASCII_RE = /[^\x00-\x7f]/;
const DATE_RE = /(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])/g;

const DIGIT_SEQUENCES = ["01234567890", "09876543210"];
const ALPHA_KEYBOARD_SEQUENCES = [
  "abcdefghijklmnopqrstuvwxyz",
  "zyxwvutsrqponmlkjihgfedcba",
  "qwertyuiop",
  "poiuytrewq",
  "asdfghjkl",
  "lkjhgfdsa",
  "zxcvbnm",
  "mnbvcxz",
  "1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik,9ol.0p;/",
  "/;p0.lo9,ki8mju7nhy6bgt5vfr4cde3xsw2zaq1",
  "1q2w3e4r5t6y7u8i9o0p",
  "q1w2e3r4t5y6u7i8o9p0",
  "qazwsxedcrfvtgbyhnujmikolp",
  "zaq1xsw2cde3vfr4bgt5nhy6mju7",
];
const ALL_SEQUENTIAL_RUNS = [...DIGIT_SEQUENCES, ...ALPHA_KEYBOARD_SEQUENCES];

const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail",
  "googlemail",
  "outlook",
  "hotmail",
  "live",
  "msn",
  "yahoo",
  "icloud",
  "me",
  "mac",
  "qq",
  "foxmail",
  "163",
  "126",
  "yeah",
  "sina",
  "sohu",
  "aliyun",
  "proton",
  "protonmail",
  "pm",
  "fastmail",
  "zoho",
  "yandex",
  "mail",
  "gmx",
  "aol",
  "example",
  "test",
  "localhost",
]);

const COMMON_WEAK_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "123456789a",
  "01234567",
  "012345678",
  "0123456789",
  "87654321",
  "987654321",
  "00000000",
  "11111111",
  "66666666",
  "88888888",
  "11223344",
  "12121212",
  "12341234",
  "123123123",
  "52013140",
  "5201314",
  "1314520",
  "13145200",
  "1q2w3e4r",
  "1q2w3e4r5t",
  "1qaz2wsx",
  "1qaz2wsx3edc",
  "qazwsxedc",
  "zaq12wsx",
  "zaq1xsw2",
  "qweasdzxc",
  "qwerasdf",
  "asdfzxcv",
  "a1b2c3d4",
  "abc12345",
  "abc123456",
  "abcd1234",
  "aa123456",
  "a1234567",
  "a12345678",
  "qwe12345",
  "qwe123456",
  "zxc12345",
  "zxc123456",
  "asd12345",
  "asd123456",
]);

const WEAK_BASE_WORDS = new Set([
  "password",
  "passwd",
  "pass",
  "mypassword",
  "admin",
  "administrator",
  "root",
  "user",
  "guest",
  "test",
  "demo",
  "login",
  "welcome",
  "letmein",
  "qwerty",
  "qwertyui",
  "qwertyuiop",
  "asdfgh",
  "asdfghjk",
  "asdfghjkl",
  "zxcvbn",
  "zxcvbnm",
  "iloveyou",
  "sunshine",
  "princess",
  "football",
  "baseball",
  "dragon",
  "monkey",
  "master",
  "shadow",
  "superman",
  "trustno1",
  "changeme",
  "default",
  "secret",
  "abcdef",
  "abcdefg",
  "abcdefgh",
  "komori",
  "komorisam",
  "komori.cc",
  "komoricc",
  "mori",
  "远方之森",
]);

const COVERABLE_WEAK_WORDS = [...WEAK_BASE_WORDS].filter((word) => word.length >= 4);

function deleet(str, oneAs = "i") {
  return str
    .replaceAll("@", "a")
    .replaceAll("4", "a")
    .replaceAll("0", "o")
    .replaceAll("3", "e")
    .replaceAll("5", "s")
    .replaceAll("$", "s")
    .replaceAll("7", "t")
    .replaceAll("!", "i")
    .replaceAll("1", oneAs);
}

function compactText(str) {
  return str.replace(/[^\p{L}\p{N}]+/gu, "");
}

function reverseText(str) {
  return [...str].reverse().join("");
}

function minTokenLength(str) {
  return NON_ASCII_RE.test(str) ? 2 : 3;
}

function addToken(target, raw, minAscii = 3) {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return;
  const threshold = NON_ASCII_RE.test(cleaned) ? 2 : minAscii;
  if (cleaned.length >= threshold) target.add(cleaned);
}

function collectEmailTokens(rawEmail, exactTokens, fuzzyTokens) {
  const fullEmail = rawEmail.trim().toLowerCase();
  const atIndex = fullEmail.indexOf("@");
  const local = fullEmail.slice(0, atIndex).trim();
  const domain = fullEmail.slice(atIndex + 1).trim();

  if (fullEmail.length >= 5) {
    exactTokens.add(fullEmail);
    const compactFull = compactText(fullEmail);
    if (compactFull.length >= 5) fuzzyTokens.add(compactFull);
  }

  if (local) {
    addToken(exactTokens, local, 3);
    const baseLocal = local.split("+", 1)[0];
    addToken(exactTokens, baseLocal, 3);

    const compactLocal = compactText(baseLocal);
    addToken(fuzzyTokens, compactLocal, 4);

    for (const part of baseLocal.split(/[._+-]+/)) {
      addToken(exactTokens, part, 4);
      addToken(fuzzyTokens, part, 4);
    }
  }

  if (domain) {
    const domainLabels = domain.split(".").filter(Boolean);
    const hostLabels = domainLabels.length > 1 ? domainLabels.slice(0, -1) : domainLabels;
    for (const label of hostLabels) {
      if (label.length >= 4 && !PUBLIC_EMAIL_DOMAINS.has(label)) {
        exactTokens.add(label);
        fuzzyTokens.add(label);
      }
    }
  }
}

function collectHandleTokens(rawHandle, exactTokens, fuzzyTokens) {
  const cleaned = rawHandle.trim().replace(/^@+/, "").toLowerCase();
  if (!cleaned) return;

  addToken(exactTokens, cleaned, 3);
  const compact = compactText(cleaned);
  addToken(fuzzyTokens, compact, 4);
  if (cleaned.length >= minTokenLength(cleaned) && compact.length >= 4) {
    exactTokens.add(compact);
  }

  for (const part of cleaned.split(/[\s._-]+/)) {
    addToken(exactTokens, part, 4);
    addToken(fuzzyTokens, part, 4);
  }
}

function extractPersonalTokens(context = {}) {
  const exactTokens = new Set();
  const fuzzyTokens = new Set();

  if (typeof context.email === "string" && context.email.includes("@")) {
    collectEmailTokens(context.email, exactTokens, fuzzyTokens);
  }

  const handles = [
    context.username,
    context.nickname,
    context.login,
    ...(Array.isArray(context.logins) ? context.logins : []),
  ];
  for (const field of handles) {
    if (typeof field !== "string" || !field.trim()) continue;
    if (field.includes("@") && !field.trim().startsWith("@")) {
      collectEmailTokens(field, exactTokens, fuzzyTokens);
    } else {
      collectHandleTokens(field, exactTokens, fuzzyTokens);
    }
  }

  return { exactTokens: [...exactTokens], fuzzyTokens: [...fuzzyTokens] };
}

function matchesPersonalInfo(lower, context) {
  const { exactTokens, fuzzyTokens } = extractPersonalTokens(context);
  if (!exactTokens.length && !fuzzyTokens.length) return false;

  const compactLower = compactText(lower);
  const deleetI = deleet(lower, "i");
  const deleetL = deleet(lower, "l");
  const compactDeleetI = compactText(deleetI);
  const compactDeleetL = compactText(deleetL);

  for (const token of exactTokens) {
    if (lower.includes(token)) return true;
    const compactToken = compactText(token);
    if (
      compactToken.length >= (NON_ASCII_RE.test(compactToken) ? 2 : 4) &&
      compactLower.includes(compactToken)
    ) {
      return true;
    }
  }

  for (const token of fuzzyTokens) {
    const isNonAscii = NON_ASCII_RE.test(token);
    if (!isNonAscii && token.length < 4) continue;
    if (isNonAscii && token.length < 2) continue;
    if (
      deleetI.includes(token) ||
      deleetL.includes(token) ||
      compactDeleetI.includes(token) ||
      compactDeleetL.includes(token)
    ) {
      return true;
    }
    if (token.length >= 4 && lower.includes(reverseText(token))) {
      return true;
    }
  }

  return false;
}

function matchesWeakBaseWord(lower) {
  const edgeTrimmed = lower.replace(/^[\d\W_]+|[\d\W_]+$/gu, "");
  const digitTrimmed = lower.replace(/^\d+|\d+$/g, "").replace(/^[^\p{L}@$!0-9]+|[^\p{L}@$!0-9]+$/gu, "");
  const alphaOnly = lower.replace(/[^\p{L}]+/gu, "");

  const candidates = new Set([lower, edgeTrimmed, digitTrimmed, alphaOnly]);
  for (const base of [edgeTrimmed, digitTrimmed]) {
    if (!base) continue;
    const dI = deleet(base, "i");
    const dL = deleet(base, "l");
    candidates.add(dI);
    candidates.add(dL);
    candidates.add(dI.replace(/[^\p{L}]+/gu, ""));
    candidates.add(dL.replace(/[^\p{L}]+/gu, ""));
  }

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (COMMON_WEAK_PASSWORDS.has(candidate) || WEAK_BASE_WORDS.has(candidate)) {
      return true;
    }
  }
  return false;
}

function hasLowDiversityOrRepetition(lower) {
  if (REPEATED_CHUNK_RE.test(lower) || LONG_SAME_RUN_RE.test(lower)) return true;

  const chars = [...lower];
  const freq = new Map();
  let maxFreq = 0;
  for (const ch of chars) {
    const next = (freq.get(ch) || 0) + 1;
    freq.set(ch, next);
    if (next > maxFreq) maxFreq = next;
  }

  if (freq.size <= 2) return true;
  if (chars.length <= 12 && freq.size <= 3) return true;
  if (maxFreq / chars.length > 0.6) return true;
  return false;
}

function hasExcessiveTrivialPattern(lower) {
  const alnum = lower.replace(/[^a-z0-9]/g, "");
  if (alnum.length >= 4 && ALL_SEQUENTIAL_RUNS.some((run) => run.includes(alnum))) {
    return true;
  }

  if (lower.length >= 16) return false;

  const covered = new Array(lower.length).fill(false);
  const mark = (start, end) => {
    for (let i = start; i < end; i += 1) covered[i] = true;
  };

  // Mark repeated runs of 3+ identical characters.
  for (let i = 0; i < lower.length; ) {
    let j = i + 1;
    while (j < lower.length && lower[j] === lower[i]) j += 1;
    if (j - i >= 3) mark(i, j);
    i = j;
  }

  // Mark digit runs (>= 3) and alpha/keyboard runs (>= 4).
  for (let i = 0; i < lower.length; i += 1) {
    for (const runs of [
      { list: DIGIT_SEQUENCES, min: 3 },
      { list: ALPHA_KEYBOARD_SEQUENCES, min: 4 },
    ]) {
      let bestEnd = i;
      for (let end = lower.length; end >= i + runs.min; end -= 1) {
        const slice = lower.slice(i, end);
        if (runs.list.some((run) => run.includes(slice))) {
          bestEnd = end;
          break;
        }
      }
      if (bestEnd > i) mark(i, bestEnd);
    }
  }

  // Mark calendar dates (YYYYMMDD).
  DATE_RE.lastIndex = 0;
  for (let match = DATE_RE.exec(lower); match; match = DATE_RE.exec(lower)) {
    mark(match.index, match.index + match[0].length);
  }

  // Mark common weak words (plain & leetspeak) of length >= 4.
  const variants = [lower, deleet(lower, "i"), deleet(lower, "l")];
  for (const variant of variants) {
    if (variant.length !== lower.length) continue;
    for (const word of COVERABLE_WEAK_WORDS) {
      let idx = variant.indexOf(word);
      while (idx !== -1) {
        mark(idx, idx + word.length);
        idx = variant.indexOf(word, idx + 1);
      }
    }
  }

  let uncovered = 0;
  for (let i = 0; i < covered.length; i += 1) {
    if (!covered[i]) uncovered += 1;
  }
  return uncovered < 4;
}

export function evaluatePasswordStrength(raw, context = {}) {
  const password = typeof raw === "string" ? raw : "";
  if (!password.length) {
    return {
      score: 0,
      level: "empty",
      valid: false,
      reason: "required",
      checks: {
        length: false,
        variety: false,
        notWeak: false,
      },
    };
  }

  const trimmedLength = password.trim().length;
  const tooShort = password.length < PASSWORD_MIN_LENGTH;
  const tooLong = password.length > PASSWORD_MAX_LENGTH;
  const whitespaceOnly = trimmedLength === 0;
  const hasControl = CONTROL_CHAR_RE.test(password);
  const lengthOk = !tooShort && !tooLong && !whitespaceOnly && !hasControl;

  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9\s]/.test(password);
  const hasSpace = /\s/.test(password.trim());
  const classes =
    Number(hasLower) +
    Number(hasUpper) +
    Number(hasDigit) +
    Number(hasSymbol) +
    (hasSpace && password.length >= 12 ? 1 : 0);

  const lower = password.toLowerCase();
  const isWeakPattern =
    matchesWeakBaseWord(lower) ||
    hasLowDiversityOrRepetition(lower) ||
    hasExcessiveTrivialPattern(lower);
  const matchesPersonal = matchesPersonalInfo(lower, context);
  const notWeak = !isWeakPattern && !matchesPersonal;
  const variety = classes >= 2 || password.length >= 16;

  let reason = null;
  if (whitespaceOnly) reason = "whitespace_only";
  else if (hasControl) reason = "invalid_chars";
  else if (tooShort) reason = "too_short";
  else if (tooLong) reason = "too_long";
  else if (!notWeak) reason = "too_weak";
  else if (!variety) reason = "needs_variety";

  let score = 1;
  if (lengthOk && notWeak && variety) {
    if (
      (password.length >= 12 && classes >= 3) ||
      (password.length >= 16 && classes >= 2) ||
      password.length >= 20
    ) {
      score = 4;
    } else if (
      (password.length >= 10 && classes >= 2) ||
      (password.length >= 8 && classes >= 3) ||
      password.length >= 16
    ) {
      score = 3;
    } else {
      score = 2;
    }
  }

  const levels = ["empty", "weak", "fair", "good", "strong"];
  return {
    score,
    level: levels[score],
    valid: reason === null,
    reason,
    checks: {
      length: lengthOk,
      variety,
      notWeak,
    },
  };
}

export function validatePassword(value, context = {}) {
  const result = evaluatePasswordStrength(value, context);
  return { ok: result.valid, reason: result.reason };
}
