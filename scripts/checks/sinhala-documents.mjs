import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import {
  BlobReader, BlobWriter, TextReader, TextWriter, ZipReader, ZipWriter,
} from "@zip.js/zip.js";
import {
  FM_ABHAYA_MAPPINGS, FM_ABHAYA_DERIVED_MAPPINGS,
  fmToUnicode, unicodeToFm,
} from "../../src/features/tools/sinhala/utils/converter.js";
import {
  convertDocumentRuns, convertDocumentText, convertSinhalaDocx,
  readDocxDocumentData,
} from "../../src/features/tools/sinhala/utils/convert-docx.js";
import {
  convertSinhalaPptx, readPptxDocumentData,
} from "../../src/features/tools/sinhala/utils/convert-pptx.js";
import { escapeXml } from "../../src/features/tools/sinhala/utils/create-docx.js";
import { analyzeSinhalaDocumentEncoding } from "../../src/features/tools/sinhala/utils/detect-encoding.js";
import { buildPdfEncodingParagraphs } from "../../src/features/tools/sinhala/utils/read-document.js";
import { createPdfPptx } from "../../src/features/tools/sinhala/pdf/create-pdf-pptx.js";

const require = createRequire(import.meta.url);
const ssgRequire = createRequire(require.resolve("vite-ssg/node"));
const { JSDOM } = await import(pathToFileURL(ssgRequire.resolve("jsdom")).href);
const { window } = new JSDOM("");
globalThis.DOMParser = window.DOMParser;
globalThis.XMLSerializer = window.XMLSerializer;
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const settings = {
  target: "unicode", options: {}, legacyFontFamily: "FMAbhaya",
  unicodeFontFamilies: {
    ascii: "Arial", hAnsi: "Arial", eastAsia: "Arial", cs: "Iskoola Pota",
  },
};
const outputText = (runs) => runs.flat().map(({ text }) => text).join("");
let splits = 0;
for (const options of [
  {}, { normalizeConjuncts: true }, { preserveConjuncts: false },
  { touchingConjuncts: true },
  { preserveRepaya: false, preserveYansaya: false, preserveRakaransaya: false },
]) {
  for (const { legacy } of [...FM_ABHAYA_MAPPINGS, ...FM_ABHAYA_DERIVED_MAPPINGS]) {
    for (let index = 1; index < legacy.length; index++) {
      const runs = [
        { text: legacy.slice(0, index), sourceFont: "FMAbhaya" },
        { text: legacy.slice(index), sourceFont: "FMAbabld" },
      ];
      assert.equal(
        outputText(convertDocumentRuns(runs, { ...settings, options }, true)),
        fmToUnicode(legacy, options),
        `${JSON.stringify(legacy)} split at ${index}: ${JSON.stringify(options)}`,
      );
      splits++;
    }
  }
}
for (const source of [
  "hello bkaÈhka", "English fj,dj English", "^Prime Focus Studios $ DNEG&",
  "^Price $ 20&", "fma% fmHa fÜ%", "^u:qrd-uOQrd& unearthing urns iqKs",
]) {
  const runs = [...source].map((text) => ({ text, sourceFont: "" }));
  assert.equal(
    outputText(convertDocumentRuns(runs, settings)),
    convertDocumentText(source, "", settings).map(({ text }) => text).join(""),
    "document classification must use complete words and preserve Latin wrappers",
  );
}

async function pack(parts) {
  const writer = new ZipWriter(new BlobWriter());
  for (const [path, text] of Object.entries(parts))
    await writer.add(path, new TextReader(text));
  return writer.close();
}
async function unpack(file) {
  const reader = new ZipReader(new BlobReader(file));
  try {
    const parts = new Map();
    for (const entry of await reader.getEntries())
      parts.set(entry.filename, await entry.getData(new TextWriter()));
    return parts;
  } finally { await reader.close(); }
}
const parse = (xml) => new DOMParser().parseFromString(xml, "application/xml");
const textOf = (xml, ns, name) =>
  [...xml.getElementsByTagNameNS(ns, name)].map((node) => node.textContent);
const examples = [
  ...["ව", "ක", "ද", "ඟ", "ඳ", "ද්‍ර", "ක්‍ර", "ක්‍ය", "ක්‍ෂ", "ර්‍ක", "ර්‍ක්‍ය"]
    .flatMap((base) => ["ෙ", "ේ", "ෛ", "ො", "ෝ", "ෞ", "ි", "ී", "ු", "ූ"]
      .map((sign) => unicodeToFm(base + sign))),
  "f;a%", "fÜ%", "f.a=da",
];
const wordRun = (text, font = "FMAbhaya", color = "FF0000") =>
  `<w:r><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}"/><w:color w:val="${color}"/></w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>`;
const drawingRun = (text, font = "FMAbhaya", color = "FF0000") =>
  `<a:r><a:rPr><a:solidFill><a:srgbClr val="${color}"/></a:solidFill><a:latin typeface="${font}"/></a:rPr><a:t>${escapeXml(text)}</a:t></a:r>`;
const splitRuns = (legacy, makeRun) =>
  makeRun("English ", "Arial", "123456") +
  [...legacy].map((text, index) => makeRun(
    text, index % 2 ? "FMAbabld" : "FMAbhaya", index % 2 ? "00FF00" : "FF0000",
  )).join("") + makeRun(" tail", "Arial", "654321");
const expected = examples.map((legacy) => `English ${fmToUnicode(legacy)} tail`);
const untouched = "<unchanged>keep this part byte-for-byte</unchanged>";

const docx = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body>${examples.map((legacy) =>
    `<w:p>${splitRuns(legacy, wordRun)}</w:p>`).join("")}
    <w:p>${wordRun("f")}<w:r><w:tab/></w:r>${wordRun("j")}<w:r><w:br/></w:r></w:p>
    </w:body></w:document>`,
  "word/header1.xml": `<w:hdr xmlns:w="${W}"><w:p>${splitRuns("fj", wordRun)}</w:p></w:hdr>`,
  "word/comments.xml": `<w:comments xmlns:w="${W}"><w:comment><w:p>${splitRuns("ffj", wordRun)}</w:p></w:comment></w:comments>`,
  "customXml/item1.xml": untouched,
});
const docxParts = await unpack(await convertSinhalaDocx(docx, settings));
const word = parse(docxParts.get("word/document.xml"));
assert.deepEqual(textOf(word, W, "p").slice(0, examples.length), expected);
assert.equal(word.getElementsByTagNameNS(W, "tab").length, 1);
assert.equal(word.getElementsByTagNameNS(W, "br").length, 1);
assert.equal(docxParts.get("customXml/item1.xml"), untouched);
assert.equal(textOf(parse(docxParts.get("word/header1.xml")), W, "p")[0], "English වෙ tail");
assert.equal(textOf(parse(docxParts.get("word/comments.xml")), W, "p")[0], "English වෛ tail");
for (const paragraph of [...word.getElementsByTagNameNS(W, "p")].slice(0, examples.length)) {
  const runs = [...paragraph.getElementsByTagNameNS(W, "r")];
  assert.equal(textOf(runs[0], W, "t")[0], "English ");
  assert.equal(runs[0].getElementsByTagNameNS(W, "color")[0].getAttributeNS(W, "val"), "123456");
  assert.equal(runs.at(-1).getElementsByTagNameNS(W, "color")[0].getAttributeNS(W, "val"), "654321");
  assert.ok(runs.slice(1, -1).every((run) =>
    !/^[\u0dcf-\u0ddf\u200d]/u.test(textOf(run, W, "t")[0])),
  "dependent signs must stay in the same Word run as their base");
}

const pptx = await pack({
  "ppt/presentation.xml": `<p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>`,
  "ppt/_rels/presentation.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/slide" Target="slides/slide1.xml"/></Relationships>`,
  "ppt/slides/slide1.xml": `<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:cSld><p:spTree><p:sp><p:txBody>${examples.map((legacy) =>
    `<a:p>${splitRuns(legacy, drawingRun)}</a:p>`).join("")}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  "customXml/item1.xml": untouched,
});
const pptxParts = await unpack(await convertSinhalaPptx(pptx, settings));
const slide = parse(pptxParts.get("ppt/slides/slide1.xml"));
assert.deepEqual(textOf(slide, A, "p"), expected);
assert.equal(pptxParts.get("customXml/item1.xml"), untouched);
assert.ok([...slide.getElementsByTagNameNS(A, "t")].every((node) =>
  !/^[\u0dcf-\u0ddf\u200d]/u.test(node.textContent)),
"dependent signs must stay in the same PowerPoint run as their base");

// PDF exports have independent spans for positioned glyphs, including glyphs
// that differ only in weight/color. Exercise both slide layout paths.
for (const positioned of [false, true]) {
  const page = {
    width: 600, height: 2500,
    paragraphs: examples.map((legacy, index) => {
      const y = 20 + index * 20;
      const bounds = { x: 20, y, width: 200, height: 14 };
      return {
        text: legacy, x: 20, y, width: 200, height: 14, alignment: "left",
        leftIndent: 0, firstLineIndent: 0, leading: 18,
        lines: [{
          ...(positioned ? { bounds } : {}),
          spans: [...legacy].map((text, glyph) => ({
            text, fontFamily: "FMAbhaya", sizeHalfPoints: 28,
            bold: Boolean(glyph % 2), color: glyph % 2 ? "FF0000" : "000000",
            ...(positioned ? { bounds: { ...bounds, x: 20 + glyph * 10, width: 10 } } : {}),
          })),
        }],
      };
    }),
  };
  const parts = await unpack(await createPdfPptx([page], settings));
  assert.deepEqual(
    textOf(parse(parts.get("ppt/slides/slide1.xml")), A, "p"),
    examples.map((legacy) => fmToUnicode(legacy)),
    `PDF to PPTX with positioned=${positioned}`,
  );
}

const reverseSettings = { ...settings, target: "legacy" };
const reverseDocx = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body><w:p>${wordRun("ව", "Iskoola Pota")}${wordRun("ෙ", "Iskoola Pota")}</w:p></w:body></w:document>`,
});
const reverseWord = await unpack(await convertSinhalaDocx(reverseDocx, reverseSettings));
assert.deepEqual(textOf(parse(reverseWord.get("word/document.xml")), W, "p"), ["fj"]);
const reversePptxParts = await unpack(pptx);
reversePptxParts.set("ppt/slides/slide1.xml", `<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:cSld><p:spTree><p:sp><p:txBody><a:p>${drawingRun("ව", "Iskoola Pota")}${drawingRun("ෙ", "Iskoola Pota")}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
const reverseSlides = await unpack(await convertSinhalaPptx(await pack(Object.fromEntries(reversePptxParts)), reverseSettings));
assert.deepEqual(textOf(parse(reverseSlides.get("ppt/slides/slide1.xml")), A, "p"), ["fj"]);

// Document encoding detection regressions: CJK + Legacy, mixed Unicode/Legacy,
// Chinese Word templates, unused Legacy styles, fontless documents, and PDF furniture.
const docxCjkLegacy = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body><w:p>${wordRun("标题：", "SimSun")}${wordRun("isxy,", "FMAbhaya")}${wordRun("（", "SimSun")}${wordRun("bkaÈhka", "FMAbhaya")}${wordRun("）", "SimSun")}</w:p></w:body></w:document>`,
});
const cjkLegacyAnalysis = analyzeSinhalaDocumentEncoding(
  (await readDocxDocumentData(docxCjkLegacy)).encodingParagraphs,
);
assert.equal(cjkLegacyAnalysis.encoding, "legacy");
assert.equal(cjkLegacyAnalysis.isMixed, false);
assert.ok(cjkLegacyAnalysis.explicitLegacyFontCount > 0);

const docxUnicodeLeadMostlyLegacy = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body>
    <w:p>${wordRun("ශ්‍රී ලංකාව", "Iskoola Pota")}</w:p>
    <w:p>${wordRun("中文说明：", "SimSun")}${wordRun("› ,xldj bkaÈhka id.rfha msysá ¥m;ls' wo kj l%Svd /lshdjla Ndr .;af;ah'", "FMAbhaya")}</w:p>
  </w:body></w:document>`,
});
const unicodeLeadAnalysis = analyzeSinhalaDocumentEncoding(
  (await readDocxDocumentData(docxUnicodeLeadMostlyLegacy)).encodingParagraphs,
);
assert.equal(unicodeLeadAnalysis.encoding, "legacy");
assert.equal(unicodeLeadAnalysis.dominant, "legacy");
assert.equal(unicodeLeadAnalysis.isMixed, true);
assert.equal(unicodeLeadAnalysis.ambiguous, false);
const convertedMixedDocx = await unpack(
  await convertSinhalaDocx(docxUnicodeLeadMostlyLegacy, settings),
);
assert.deepEqual(textOf(parse(convertedMixedDocx.get("word/document.xml")), W, "p"), [
  "ශ්‍රී ලංකාව",
  "中文说明：ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි. අද නව ක්‍රීඩා රැකියාවක් භාර ගත්තේය.",
]);

// Chinese Word/WPS template: ascii=FMAbhaya while hAnsi/eastAsia=宋体.
const docxChineseTemplate = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:rPr><w:rFonts w:ascii="FMAbhaya" w:hAnsi="宋体" w:eastAsia="宋体"/></w:rPr><w:t>bkaÈhka</w:t></w:r></w:p></w:body></w:document>`,
});
const chineseTemplateAnalysis = analyzeSinhalaDocumentEncoding(
  (await readDocxDocumentData(docxChineseTemplate)).encodingParagraphs,
);
assert.equal(chineseTemplateAnalysis.encoding, "legacy");
assert.ok(chineseTemplateAnalysis.explicitLegacyFontCount > 0);
const convertedChineseTemplate = await unpack(
  await convertSinhalaDocx(docxChineseTemplate, settings),
);
assert.deepEqual(
  textOf(parse(convertedChineseTemplate.get("word/document.xml")), W, "p"),
  ["ඉන්දියන්"],
);

// Unicode DOCX built on a Normal style that still declares ascii=FMAbhaya and
// includes eastAsia-hinted Chinese smart quotes must stay Unicode and untouched.
const docxUnicodeWithLegacyTemplate = await pack({
  "word/styles.xml": `<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:rPr><w:rFonts w:ascii="FMAbhaya" w:hAnsi="FMAbhaya" w:eastAsia="宋体" w:cs="Iskoola Pota"/></w:rPr></w:style><w:style w:type="character" w:styleId="UnusedFM"><w:rPr><w:rFonts w:ascii="FMAbhaya" w:hAnsi="FMAbhaya"/></w:rPr></w:style></w:styles>`,
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body><w:p><w:r><w:rPr><w:rFonts w:hint="eastAsia"/></w:rPr><w:t>“中文注释”</w:t></w:r><w:r><w:t> ශ්‍රී ලංකාව</w:t></w:r></w:p></w:body></w:document>`,
});
const unicodeTemplateAnalysis = analyzeSinhalaDocumentEncoding(
  (await readDocxDocumentData(docxUnicodeWithLegacyTemplate)).encodingParagraphs,
);
assert.equal(unicodeTemplateAnalysis.encoding, "unicode");
assert.equal(unicodeTemplateAnalysis.isMixed, false);
assert.equal(unicodeTemplateAnalysis.legacyCount, 0);
const convertedUnicodeTemplate = await unpack(
  await convertSinhalaDocx(docxUnicodeWithLegacyTemplate, settings),
);
assert.deepEqual(
  textOf(parse(convertedUnicodeTemplate.get("word/document.xml")), W, "p"),
  ["“中文注释” ශ්‍රී ලංකාව"],
);

// Fontless Legacy DOCX (raw FM + CJK in Calibri) and pure CJK/English DOCX.
const docxFontlessLegacy = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body><w:p>${wordRun("第一课：isxy,（bkaÈhka）", "Calibri")}</w:p></w:body></w:document>`,
});
assert.equal(
  analyzeSinhalaDocumentEncoding(
    (await readDocxDocumentData(docxFontlessLegacy)).encodingParagraphs,
  ).encoding,
  "legacy",
);

const docxPureCjkEnglish = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body><w:p>${wordRun("第 1 课 2026 年 — “你好世界” 10 km, 5 kg, id: 123, ui/cjk", "SimSun")}</w:p></w:body></w:document>`,
});
const pureCjkAnalysis = analyzeSinhalaDocumentEncoding(
  (await readDocxDocumentData(docxPureCjkEnglish)).encodingParagraphs,
);
assert.equal(pureCjkAnalysis.encoding, null);
assert.equal(pureCjkAnalysis.unicodeCount, 0);
assert.equal(pureCjkAnalysis.legacyCount, 0);

const docxBalancedMixed = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body><w:p>${wordRun("සිංහල ", "Iskoola Pota")}${wordRun("isxy,", "FMAbhaya")}</w:p></w:body></w:document>`,
});
const balancedDocxAnalysis = analyzeSinhalaDocumentEncoding(
  (await readDocxDocumentData(docxBalancedMixed)).encodingParagraphs,
);
assert.equal(balancedDocxAnalysis.encoding, null);
assert.equal(balancedDocxAnalysis.isMixed, true);
assert.equal(balancedDocxAnalysis.ambiguous, true);

// DOCX body-first priority: Unicode header must not flip Legacy body.
const docxLegacyBodyUnicodeHeader = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body><w:p>${wordRun("isxy, bkaÈhka", "FMAbhaya")}</w:p></w:body></w:document>`,
  "word/header1.xml": `<w:hdr xmlns:w="${W}"><w:p>${wordRun("ශ්‍රී ලංකා ප්‍රජාතාන්ත්‍රික සමාජවාදී ජනරජය", "Iskoola Pota")}</w:p></w:hdr>`,
});
const bodyPriorityDocx = analyzeSinhalaDocumentEncoding(
  (await readDocxDocumentData(docxLegacyBodyUnicodeHeader)).encodingParagraphs,
);
assert.equal(bodyPriorityDocx.encoding, "legacy");
assert.equal(bodyPriorityDocx.isMixed, false);

// PPTX with CJK + Slide 1 Unicode title + Legacy body.
const pptxMixed = await pack({
  "ppt/presentation.xml": `<p:presentation xmlns:p="${P}" xmlns:r="${R}"><p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst></p:presentation>`,
  "ppt/_rels/presentation.xml.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/slide" Target="slides/slide1.xml"/><Relationship Id="rId2" Type="${R}/slide" Target="slides/slide2.xml"/></Relationships>`,
  "ppt/slides/slide1.xml": `<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:cSld><p:spTree><p:sp><p:txBody><a:p>${drawingRun("සිංහල", "Iskoola Pota")}${drawingRun(" 课程介绍", "SimSun")}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
  "ppt/slides/slide2.xml": `<p:sld xmlns:p="${P}" xmlns:a="${A}"><p:cSld><p:spTree><p:sp><p:txBody><a:p>${drawingRun("中文：", "SimSun")}${drawingRun(",xldj bkaÈhka id.rfha msysá ¥m;ls'", "FMAbhaya")}</a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
});
const pptxMixedAnalysis = analyzeSinhalaDocumentEncoding(
  (await readPptxDocumentData(pptxMixed)).encodingParagraphs,
);
assert.equal(pptxMixedAnalysis.encoding, "legacy");
assert.equal(pptxMixedAnalysis.isMixed, true);
assert.equal(pptxMixedAnalysis.ambiguous, false);

// PDF body-first priority: repeated Unicode running headers/page numbers must
// not outweigh Legacy body text, and Wingdings bullets must be ignored.
const pdfLegacyWithUnicodeHeaders = [1, 2, 3].map((pageNum) => ({
  paragraphs: [
    {
      runningPosition: "header",
      lines: [{ spans: [{ text: `ශ්‍රී ලංකා ප්‍රජාතාන්ත්‍රික සමාජවාදී ජනරජය - පිටුව ${pageNum}`, fontFamily: "Iskoola Pota" }] }],
    },
    {
      lines: [
        { spans: [{ text: "中文说明 ", fontFamily: "SimSun" }, { text: "isxy, bkaÈhka", fontFamily: "FMAbhaya" }] },
        { spans: [{ text: ",xldj", fontFamily: "FMAbhaya" }] },
      ],
    },
  ],
}));
const pdfLegacyAnalysis = analyzeSinhalaDocumentEncoding(
  buildPdfEncodingParagraphs(pdfLegacyWithUnicodeHeaders),
);
assert.equal(pdfLegacyAnalysis.encoding, "legacy");
assert.equal(pdfLegacyAnalysis.isMixed, false);

const pdfUnicodeWithWingdings = [{
  paragraphs: [{
    lines: [{
      spans: [
        { text: "l", fontFamily: "Wingdings" },
        { text: " ශ්‍රී ලංකාව 2026 中文", fontFamily: "Iskoola Pota" },
      ],
    }],
  }],
}];
const pdfUnicodeAnalysis = analyzeSinhalaDocumentEncoding(
  buildPdfEncodingParagraphs(pdfUnicodeWithWingdings),
);
assert.equal(pdfUnicodeAnalysis.encoding, "unicode");
assert.equal(pdfUnicodeAnalysis.isMixed, false);

// Explicit FMAbhaya runs (e.g. linguistics/typography sign tables) must still
// convert bare dependent vowel signs unconditionally, including braided `M/`ME
// aliases even when split across formatting runs.
const docxExplicitFmSigns = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body>
    <w:p>${wordRun("d e s f a % _", "FMAbhaya")}</w:p>
    <w:p>${wordRun("`", "FMAbhaya")}${wordRun("M", "FMAbabld")}${wordRun(" `ME l`M", "FMAbhaya")}</w:p>
  </w:body></w:document>`,
});
const convertedExplicitSignsDocx = await unpack(
  await convertSinhalaDocx(docxExplicitFmSigns, settings),
);
assert.deepEqual(
  textOf(parse(convertedExplicitSignsDocx.get("word/document.xml")), W, "p"),
  ["ා ැ ි ෙ ් ්‍ර ර්‍", "ළු ළූ කළු"],
);

// Fontless mixed Legacy DOCX (no FM font declared) must preserve non-Sinhala
// tokens and mixed-case acronyms while still decoding valid FM compounds,
// braided `M/`ME aliases, and `◌` typographic signs.
const docxFontlessMixed = await pack({
  "word/document.xml": `<w:document xmlns:w="${W}"><w:body>
    <w:p>${wordRun("deepseek UTF-8 3.14 10km w;awvx.=jg ◌d ◌fda", "Calibri")}</w:p>
    <w:p>${wordRun("isxy, BSc MBA MBBS PhD l`M `ME", "Calibri")}</w:p>
  </w:body></w:document>`,
});
const convertedFontlessMixedDocx = await unpack(
  await convertSinhalaDocx(docxFontlessMixed, settings),
);
assert.deepEqual(
  textOf(parse(convertedFontlessMixedDocx.get("word/document.xml")), W, "p"),
  [
    "deepseek UTF-8 3.14 10km අත්අඩංගුවට ◌ා ◌ෝ",
    "සිංහල BSc MBA MBBS PhD කළු ළූ",
  ],
);

window.close();
console.log(`检查通过：文档跨样式拼合 ${splits} 个拆分位置，DOCX/PPTX/PDF 导出各 ${examples.length} 组用例、反向转换及多场景编码识别回归。`);
