import { extractPdfText } from "../pdf/pdf-text.js";
import { readDocxDocumentData } from "./convert-docx.js";

export function buildPdfEncodingParagraphs(pages) {
  return pages.flatMap((page) =>
    page.paragraphs.map((paragraph) => ({
      isBody: !paragraph.pageNumber && !paragraph.runningPosition,
      runs: paragraph.lines.flatMap((line, lineIndex) => [
        ...(lineIndex > 0 ? [{ text: " ", sourceFont: "" }] : []),
        ...line.spans.map((span) => ({
          text: span.text,
          sourceFont: span.fontFamily || "",
        })),
      ]),
    })),
  );
}

async function readPdf(file, includeLayout, onStage) {
  const pdfjs = await import("pdfjs-dist/build/pdf.mjs");
  const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url"))
    .default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const data = new Uint8Array(await file.arrayBuffer());
  onStage?.("parsing");
  const task = pdfjs.getDocument({ data, fontExtraProperties: true });
  try {
    const pdf = await task.promise;
    const pages = [];
    const layouts = [];
    const readLayout = includeLayout
      ? (await import("../pdf/pdf-layout.js")).readPdfPageLayout
      : null;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      try {
        if (readLayout) {
          const layout = await readLayout(page, pdfjs);
          layouts.push(layout);
          pages.push(layout.paragraphs.map(({ text }) => text).join("\n"));
        } else {
          const content = await page.getTextContent();
          const operators = await page.getOperatorList();
          const { repairPdfUnicodeText } =
            await import("../pdf/pdf-unicode-text.js");
          pages.push(
            extractPdfText(
              await repairPdfUnicodeText(page, content, operators, pdfjs.OPS),
            ),
          );
        }
      } finally {
        page.cleanup();
      }
    }
    const text = pages.join("\n\n");
    if (!includeLayout) return text;
    const { createPdfDocx } = await import("../pdf/create-pdf-docx.js");
    const { analyzePdfDocument } = await import("../pdf/pdf-document-analysis.js");
    const analysis = analyzePdfDocument(layouts);
    return {
      text,
      sourceDocx: await createPdfDocx(analysis.pages),
      pdfPages: analysis.pages,
      pdfSuggestedFormat: analysis.format,
      encodingParagraphs: buildPdfEncodingParagraphs(analysis.pages),
    };
  } finally {
    await task.destroy();
  }
}

export async function readSinhalaDocument(
  file,
  { includeLayout = false, onStage } = {},
) {
  onStage?.("reading");
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension === "docx") {
    const { text, encodingParagraphs } = await readDocxDocumentData(
      file,
      onStage,
    );
    return includeLayout
      ? { text, sourceDocx: null, encodingParagraphs }
      : text;
  }
  if (extension === "pptx") {
    const { readPptxDocumentData } = await import("./convert-pptx.js");
    const { text, encodingParagraphs } = await readPptxDocumentData(
      file,
      onStage,
    );
    return includeLayout
      ? { text, sourceDocx: null, encodingParagraphs }
      : text;
  }
  if (extension === "pdf") return readPdf(file, includeLayout, onStage);
  throw new Error("仅支持 DOCX、PPTX 或 PDF 文件");
}
