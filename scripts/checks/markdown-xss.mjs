import assert from "node:assert/strict";

import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { renderToString } from "@vue/server-renderer";
import MarkdownIt from "markdown-it";
import MarkdownItAttrs from "markdown-it-attrs";
import MarkdownItBracketedSpans from "markdown-it-bracketed-spans";
import { createSSRApp, h } from "vue";
import {
  parseDomFragmentToAst,
  parseHtmlToAst as parseBrowserHtmlToAst,
  serializeAstToHtml as serializeBrowserAstToHtml,
} from "../../src/features/markdown/utils/html-parser-browser.js";

import { projectMarkdownComponentProps } from "../../src/features/markdown/utils/markdown-component-props.js";
import { alertPlugin } from "../../src/features/markdown/plugins/markdown-it-alert.js";
import {
  chatContainerPlugin,
  chatHeaderPlugin,
  momentsPlugin,
} from "../../src/features/markdown/plugins/markdown-it-chat.js";
import {
  codePlugin,
  parseCodeFenceInfo,
} from "../../src/features/markdown/plugins/markdown-it-code.js";
import { footnotePlugin } from "../../src/features/markdown/plugins/markdown-it-footnote.js";
import { rubyPlugin } from "../../src/features/markdown/plugins/markdown-it-ruby.js";
import { linkIconPlugin } from "../../src/features/markdown/plugins/markdown-it-link-icon.js";
import { mermaidPlugin } from "../../src/features/markdown/plugins/markdown-it-mermaid.js";
import { taskStatusPlugin } from "../../src/features/markdown/plugins/markdown-it-task-status.js";
import { collectFenceLanguages } from "../../src/features/markdown/utils/load-markdown-features.js";
import { loadMathJaxPlugin } from "../../src/features/markdown/utils/mathjax-svg.js";
import {
  parseHtmlFragment,
  renderHtmlFragment,
} from "../../src/features/markdown/utils/render-html-vnodes.js";
import { sanitizeMarkdownHtml } from "../../src/features/markdown/utils/sanitize-html.js";

import { COMMENT_MARKDOWN } from "../../src/features/comments/utils/comment-markdown.js";
import { resolveMarkdownExtensions } from "../../src/features/markdown/utils/markdown-extensions.js";
import {
  MARKDOWN_MODE_CUSTOM,
  MARKDOWN_MODE_READER,
  MARKDOWN_MODE_STANDARD,
  createMarkdownRenderer,
} from "../../src/features/markdown/utils/render-markdown.js";

const custom = createMarkdownRenderer({ mode: MARKDOWN_MODE_CUSTOM });
const standard = createMarkdownRenderer({ mode: MARKDOWN_MODE_STANDARD });
const reader = createMarkdownRenderer({ mode: MARKDOWN_MODE_READER });
assert.doesNotMatch(custom("before\nafter <span>HTML</span>"), /<br|<span>/u);
assert.match(standard("https://example.com"), /<a href=/u);
assert.doesNotMatch(reader("https://example.com"), /<a href=/u);

const customWithFootnotes = createMarkdownRenderer({
  mode: MARKDOWN_MODE_CUSTOM,
  parserOptions: { html: true },
  plugins: [footnotePlugin],
});
assert.match(customWithFootnotes("<strong>example</strong>[^a]\n\n[^a]: note"), /<strong>example<\/strong>.*footnote-ref/u);
// Rendering with a router must keep literal footnote links available to
// the mobile pagination engine.
const unscopedFootnoteHtml = await renderToString(createSSRApp({
  render: () => h("div", renderHtmlFragment(
    parseHtmlFragment(customWithFootnotes("body[^a]\n\n[^a]: note")),
    null,
    { currentRoute: { value: { fullPath: "/novel/example" } } },
  )),
}));
assert.match(unscopedFootnoteHtml, /href="#fn1"/u);
assert.match(unscopedFootnoteHtml, /href="#fnref1"/u);

const expectedExtensions = resolveMarkdownExtensions(MARKDOWN_MODE_CUSTOM, {
  extensions: ["footnotes"],
});
assert.ok(expectedExtensions.has("footnotes"));
assert.ok(!expectedExtensions.has("paragraphComments"));
assert.ok(!resolveMarkdownExtensions(MARKDOWN_MODE_CUSTOM).has("linkCards"));

const commentExtensions = resolveMarkdownExtensions(MARKDOWN_MODE_CUSTOM, COMMENT_MARKDOWN);
const comment = createMarkdownRenderer({
  mode: MARKDOWN_MODE_CUSTOM,
  parserOptions: COMMENT_MARKDOWN.parserOptions,
  plugins: [
    MarkdownItBracketedSpans,
    [MarkdownItAttrs, { allowedAttributes: COMMENT_MARKDOWN.allowedAttributes }],
    footnotePlugin,
  ],
  wikiLinks: commentExtensions.has("wikiLinks"),
  linkCards: commentExtensions.has("linkCards"),
});
const commentOutput = comment(
  'first\nsecond <span>HTML</span>\n\n[tip]{.custom #unique data-tip="hint"}[^a]\n\n[^a]: note',
);
assert.match(commentOutput, /first<br>\nsecond <span>HTML<\/span>/u);
assert.match(commentOutput, /<span data-tip="hint">tip<\/span>/u);
assert.doesNotMatch(commentOutput, /class="custom"|id="unique"/u);
for (const anchorScope of ["preview-", "published-"]) {
  const fragment = parseHtmlFragment(commentOutput, anchorScope);
  const output = await renderToString(createSSRApp({
    render: () => h("div", renderHtmlFragment(fragment)),
  }));
  assert.match(output, new RegExp(`href="#${anchorScope}fn1"`, "u"));
  assert.match(output, new RegExp(`id="${anchorScope}fn1"`, "u"));
}

const imageSrc = "https://example.com/image.png";
const imageTag = `<img width="807" height="207" alt="Screenshot &amp; notes" src="${imageSrc}" onerror="alert(1)" />`;
const commentWithImage = await renderToString(createSSRApp({
  render: () => h("div", renderHtmlFragment(parseHtmlFragment(comment(imageTag)))),
}));
assert.ok(commentWithImage.includes(`src="${imageSrc}"`));
assert.match(commentWithImage, /<img[^>]*width="807"[^>]*height="207"/u);
assert.match(commentWithImage, /alt="Screenshot &amp; notes"/u);
assert.doesNotMatch(commentWithImage, /onerror/u);

const attachmentVideoUrl = "https://github.com/user-attachments/assets/12345678-1234-1234-1234-123456789012";
const renderedComment = (source) => renderToString(createSSRApp({
  render: () => h("div", renderHtmlFragment(parseHtmlFragment(comment(source)))),
}));
const attachmentVideo = await renderedComment(attachmentVideoUrl);
assert.match(attachmentVideo, /<video[^>]*controls/u);
assert.ok(attachmentVideo.includes(`src="${attachmentVideoUrl}"`));
for (const source of [`inline ${attachmentVideoUrl}`, `![picture](${attachmentVideoUrl})`, `[video](${attachmentVideoUrl})`, "```\n" + attachmentVideoUrl + "\n```", '[report.pdf](https://github.com/user-attachments/files/123/report.pdf)', 'https://github.com.evil.example/user-attachments/assets/12345678-1234-1234-1234-123456789012']) {
  assert.doesNotMatch(await renderedComment(source), /<video/u);
}
assert.match(await renderedComment('[report.pdf](https://github.com/user-attachments/files/123/report.pdf)'), /href="https:\/\/github.com\/user-attachments\/files\/123\/report.pdf"/u);

const previewSource = "blob:attachment-preview";
const previewResources = new Map([[attachmentVideoUrl, previewSource]]);
const renderPreview = (source) => renderToString(createSSRApp({
  render: () => h("div", renderHtmlFragment(parseHtmlFragment(comment(source)), null, null, previewResources)),
}));
assert.match(await renderPreview(attachmentVideoUrl), /<video[^>]*src="blob:attachment-preview"/u);
assert.match(await renderPreview(`![preview](${attachmentVideoUrl})`), /<img[^>]*src="blob:attachment-preview"/u);
assert.ok((await renderedComment(attachmentVideoUrl)).includes(`src="${attachmentVideoUrl}"`));
const signedPreview = "https://private-user-images.githubusercontent.com/123/456-12345678-1234-1234-1234-123456789012.png?jwt=fixture";
previewResources.set(attachmentVideoUrl, signedPreview);
assert.ok((await renderPreview(`![preview](${attachmentVideoUrl})`)).includes('src="' + signedPreview + '"'));
previewResources.set(attachmentVideoUrl, "https://example.com/private.png");
assert.ok((await renderPreview(`![preview](${attachmentVideoUrl})`)).includes(`src="${attachmentVideoUrl}"`));

const xssPayloads = [
  "<script>console.log('XSS-1')</script>",
  "<img src=x onerror=\"console.log('XSS-2')\">",
  "<svg onload=\"console.log('XSS-3')\"></svg>",
  "<a href=\"javascript:console.log('XSS-4')\">click</a>",
  "<iframe src=\"javascript:console.log('XSS-5')\"></iframe>",
  "<video src=x onerror=\"console.log('XSS-6')\"></video>",
  "<details open ontoggle=\"console.log('XSS-7')\"></details>",
  "<marquee onstart=\"console.log('XSS-8')\"></marquee>",
  "<ScRiPt>console.log('XSS-9')</ScRiPt>",
  '<img src=x onerror="&#99;&#111;&#110;&#115;&#111;&#108;&#101;&#46;&#108;&#111;&#103;&#40;&#39;&#88;&#83;&#83;&#45;&#49;&#48;&#39;&#41;">',
  "<object data=\"data:text/html,<script>console.log('XSS-11')</script>\"></object>",
  "<form action=\"javascript:console.log('XSS-12')\" onsubmit=\"console.log('XSS-12')\"><input type=submit></form>",
  "<body onload=\"console.log('XSS-13')\"></body>",
  "<input onfocus=\"console.log('XSS-14')\" autofocus>",
  "<textarea onfocus=\"console.log('XSS-15')\" autofocus></textarea>",
];

const dangerousVariants = [
  '<a href="java&#x09;script:alert(1)">tab</a>',
  '<a href="jav&#x61;script:alert(1)">entity</a>',
  '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
  '<button formaction="javascript:alert(1)">submit</button>',
  '<svg><use xlink:href="javascript:alert(1)"></use></svg>',
  '<svg><a href="data:text/html,<script>alert(1)</script>">svg</a></svg>',
  '<img src="data:text/html,<script>alert(1)</script>">',
  '<div is="script" style="background:url(javascript:alert(1))">x</div>',
  '<a ping="https://tracker.example" href="/safe">safe</a>',
];

const blockedTags =
  /<(?:script|style|iframe|object|embed|applet|base|link|meta|form|textarea|select|template|noscript|marquee|video)\b/iu;
const blockedAttributes =
  /\s(?:on[a-z]+|srcdoc|action|formaction|autofocus|ping|is)=/iu;
const blockedProtocols = /(?:javascript|data:text\/html)\s*:/iu;
const rawHtmlMarkdown = new MarkdownIt({ html: true });

for (const payload of [...xssPayloads, ...dangerousVariants]) {
  for (const html of [payload, rawHtmlMarkdown.render(payload), comment(payload)]) {
    const sanitized = sanitizeMarkdownHtml(html);
    assert.doesNotMatch(sanitized, blockedTags, payload);
    assert.doesNotMatch(sanitized, blockedAttributes, payload);
    assert.doesNotMatch(sanitized, blockedProtocols, payload);
  }

}

const safeHtml = sanitizeMarkdownHtml(`
  <div id="safe" class="native-html" style="color:red">
    <u>underline</u><small>small</small>
    <details open><summary>summary</summary><p>content</p></details>
    <a href="#inside">anchor</a>
    <img src="/images/article.png" alt="article" width="320" height="180"
      style="max-width:100%;height:auto;width:320px;color:red">
    <input type="checkbox" checked class="task-list-item-checkbox">
    <button type="button" class="comment-trigger" data-paragraph-id="p-1"
      data-source-type="article" aria-label="打开段评">comment</button>
  </div>
`);

for (const tag of ["u", "small", "details", "summary", "div", "img", "input", "button"]) {
  assert.match(safeHtml, new RegExp(`<${tag}\\b`, "u"));
}
assert.match(safeHtml, /href="#inside"/u);
assert.match(safeHtml, /style="max-width: 100%; height: auto; width: 320px"/u);
assert.doesNotMatch(safeHtml, /color\s*:/iu);
assert.match(safeHtml, /type="checkbox"/u);
assert.match(safeHtml, /disabled=""/u);
assert.match(safeHtml, /data-paragraph-id="p-1"/u);

const safeUrls = sanitizeMarkdownHtml(`
  <a href="https://example.com" target="_blank">https</a>
  <a href="mailto:test@example.com">mail</a>
  <a href="../relative">relative</a>
  <img src="data:image/png;base64,iVBORw0KGgo=" alt="data image">
`);
assert.match(safeUrls, /href="https:\/\/example.com"/u);
assert.match(safeUrls, /rel="noopener noreferrer"/u);
assert.match(safeUrls, /href="mailto:test@example.com"/u);
assert.match(safeUrls, /href="\.\.\/relative"/u);
assert.match(safeUrls, /src="data:image\/png;base64,iVBORw0KGgo="/u);

const mathJaxHtml = sanitizeMarkdownHtml(`
  <mjx-container jax="SVG" display="true" style="position:relative"
    data-reader-latex-source="E = mc^2" data-reader-math-display="true">
    <svg xmlns="http://www.w3.org/2000/svg" width="1ex" height="1ex"
      viewBox="0 0 100 100" role="img" focusable="false"
      style="vertical-align:-0.025ex">
      <defs><path id="MJX-1" d="M0 0" fill="currentColor"></path></defs>
      <g transform="scale(1,-1)"><use xlink:href="#MJX-1"></use></g>
    </svg>
  </mjx-container>
`);
for (const tag of ["mjx-container", "svg", "defs", "path", "g", "use"]) {
  assert.match(mathJaxHtml, new RegExp(`<${tag}\\b`, "u"));
}
assert.match(mathJaxHtml, /xlink:href="#MJX-1"/u);
assert.match(mathJaxHtml, /data-reader-latex-source="E = mc\^2"/u);
assert.match(mathJaxHtml, /style="position: relative"/u);
assert.match(mathJaxHtml, /style="vertical-align: -0.025ex"/u);

const mathMarkdown = new MarkdownIt();
mathMarkdown.use(await loadMathJaxPlugin());
const actualMathJaxHtml = sanitizeMarkdownHtml(
  mathMarkdown.render("$\\frac{a}{b}+\\sqrt{x}$\n\n$$\\sum_{i=1}^{n} i$$"),
);
assert.match(actualMathJaxHtml, /<mjx-break\b[^>]*size="\d+"/u);
assert.match(actualMathJaxHtml, /<mjx-container\b[^>]*display="true"/u);
assert.match(actualMathJaxHtml, /data-latex=/u);
assert.match(actualMathJaxHtml, /<defs><path/u);
assert.match(actualMathJaxHtml, /<use\b[^>]*xlink:href="#MJX-/u);

const actualMathJaxTextHtml = sanitizeMarkdownHtml(
  mathMarkdown.render("$\\text{这是中文}$"),
);
assert.match(
  actualMathJaxTextHtml,
  /<text\b[^>]*font-size="[\d.]+px"[^>]*font-family="serif"[^>]*>这是中文<\/text>/u,
);

const markerNames = ["alert", "chat", "moment", "code", "link-icon", "mermaid"];
assert.deepEqual(parseCodeFenceInfo('javascript title="hello.js"'), {
  language: "javascript",
  title: "hello.js",
});
assert.deepEqual(parseCodeFenceInfo("css title='theme file.css'"), {
  language: "css",
  title: "theme file.css",
});
assert.deepEqual(parseCodeFenceInfo('title="untagged.txt"'), {
  language: "",
  title: "untagged.txt",
});
assert.deepEqual(parseCodeFenceInfo("typescript"), {
  language: "typescript",
  title: "",
});
assert.deepEqual(
  collectFenceLanguages(
    '```js title="safe.js"\ncode\n```\n\n```title="plain.txt"\ntext\n```',
  ),
  ["javascript"],
);
const markerHtml = sanitizeMarkdownHtml(
  markerNames
    .map(
      (name) =>
        `<markdown-${name} data-markdown-props="%7B%7D"></markdown-${name}>`,
    )
    .join(""),
);
for (const name of markerNames) {
  assert.match(markerHtml, new RegExp(`<markdown-${name}\\b`, "u"));
}

const componentMarkdown = new MarkdownIt({ html: true });
componentMarkdown
  .use(alertPlugin)
  .use(chatHeaderPlugin)
  .use(chatContainerPlugin)
  .use(momentsPlugin)
  .use(codePlugin)
  .use(footnotePlugin)
  .use(taskStatusPlugin)
  .use(mermaidPlugin)
  .use(linkIconPlugin);
const componentHtml = sanitizeMarkdownHtml(
  componentMarkdown.render(`
> [!note] Safe alert
> alert body

> [!chat] **Mori** · online
>
> > **Mori** 10:30 · sent
> > safe chat

> [!moment] **Mori** · now · Kunming
>
> safe moment
>
> ![safe](https://example.com/image.png)
>
> ❤️ 1 · 💬 2 · 🔁 3

[external](https://example.com)

- [x] task

footnote[^1]

[^1]: safe footnote

\`\`\`js title="safe.js"
const safe = true;
\`\`\`

\`\`\`mermaid
flowchart TD
  A --> B
\`\`\`
`),
);
const componentFragment = parseHtmlFragment(componentHtml);
const projectedMarkerNames = new Set();
let projectedCodeProps;
const visitMarker = (node) => {
  if (node.tagName?.startsWith("markdown-")) {
    const encoded = node.attrs?.find(
      (attribute) => attribute.name === "data-markdown-props",
    )?.value;
    const projectedProps = projectMarkdownComponentProps(node.tagName, encoded);
    assert.ok(projectedProps, node.tagName);
    if (node.tagName === "markdown-code") projectedCodeProps = projectedProps;
    projectedMarkerNames.add(node.tagName.replace(/^markdown-/u, ""));
  }
  for (const child of node.childNodes || []) visitMarker(child);
};
visitMarker(componentFragment);
assert.deepEqual([...projectedMarkerNames].sort(), [...markerNames].sort());
assert.deepEqual(projectedCodeProps, {
  code: "const safe = true;\n",
  language: "js",
  title: "safe.js",
});
assert.match(componentHtml, /data-task-status="x"/u);
assert.match(componentHtml, /data-task-tone="success"/u);
assert.match(componentHtml, /class="footnote-ref"/u);
assert.match(componentHtml, /class="footnote-backref"/u);
assert.match(componentHtml, /href="#fn1"/u);
assert.match(componentHtml, /href="#fnref1"/u);

const encodeProps = (value) => encodeURIComponent(JSON.stringify(value));
const alertProps = projectMarkdownComponentProps(
  "markdown-alert",
  encodeProps({
    type: "warning",
    titleHtml: '<img src=x onerror="alert(1)">title',
    foldable: true,
    innerHTML: "<script>alert(1)</script>",
    onclick: "alert(1)",
    unknown: "discard",
  }),
);
assert.deepEqual(Object.keys(alertProps).sort(), [
  "collapsed",
  "foldable",
  "icon",
  "titleHtml",
  "type",
]);
assert.equal(alertProps.innerHTML, undefined);
assert.equal(alertProps.onclick, undefined);
assert.doesNotMatch(sanitizeMarkdownHtml(alertProps.titleHtml), blockedAttributes);

const momentProps = projectMarkdownComponentProps(
  "markdown-moment",
  encodeProps({
    username: "Mori",
    images: [
      { url: "https://example.com/safe.png", alt: "safe", onerror: "bad" },
      { url: "javascript:alert(1)", alt: "bad" },
      { url: "data:image/svg+xml,<svg onload=alert(1)>", alt: "bad" },
    ],
    stats: { like: "1", comment: "2", share: "3", constructor: "bad" },
    comments: [],
    innerHTML: "bad",
  }),
);
assert.deepEqual(momentProps.images, [
  { url: "https://example.com/safe.png", alt: "safe" },
]);
assert.deepEqual(momentProps.stats, { like: "1", comment: "2", share: "3" });
assert.equal(momentProps.innerHTML, undefined);

assert.equal(
  projectMarkdownComponentProps(
    "markdown-link-icon",
    encodeProps({ src: "javascript:alert(1)", innerHTML: "bad" }),
  ),
  null,
);
assert.deepEqual(
  projectMarkdownComponentProps(
    "markdown-link-icon",
    encodeProps({ src: "https://example.com/favicon.ico", innerHTML: "bad" }),
  ),
  { src: "https://example.com/favicon.ico" },
);
assert.equal(projectMarkdownComponentProps("markdown-code", "%E0%A4%A"), null);
assert.equal(projectMarkdownComponentProps("markdown-unknown", encodeProps({})), null);

const attrsMarkdown = new MarkdownIt({ html: true })
  .use(MarkdownItBracketedSpans)
  .use(MarkdownItAttrs, { allowedAttributes: ["id", "class", "data-tip"] })
  .use(footnotePlugin)
  .use(rubyPlugin);
const attrsHtml = sanitizeMarkdownHtml(
  attrsMarkdown.render(
    '![image](/safe.png){#safe .wide onerror="alert(1)" style="color:red" src="javascript:alert(1)"}\n\n[text](/safe){#link .safe onclick="alert(1)" href="javascript:alert(1)"}',
  ),
);
assert.match(attrsHtml, /id="safe"/u);
assert.match(attrsHtml, /class="wide"/u);
assert.match(attrsHtml, /src="\/safe.png"/u);
assert.match(attrsHtml, /href="\/safe"/u);
assert.doesNotMatch(attrsHtml, blockedAttributes);
assert.doesNotMatch(attrsHtml, /style=/iu);
assert.doesNotMatch(attrsHtml, /javascript:/iu);

const inlineContainerHtml = sanitizeMarkdownHtml(attrsMarkdown.render(
  '- [[ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි.]{.font-abhaya}\n  [标准 Unicode 文本 `Abhaya Libre`]{.tooltip-content}]{.tooltip}\n\nBefore [**bold** and *italic*]{#inline .one .two data-tip="Tooltip text with spaces" onclick="alert(1)" style="color:red" href="javascript:alert(1)" data-unknown="blocked"} after.',
));
assert.match(inlineContainerHtml, /<li><span class="tooltip"><span class="font-abhaya">ශ්‍රී ලංකාව ඉන්දියන් සාගරයේ පිහිටි දූපතකි\.<\/span>\n<span class="tooltip-content">标准 Unicode 文本 <code>Abhaya Libre<\/code><\/span><\/span><\/li>/u);
assert.match(inlineContainerHtml, /Before <span id="inline" class="one two" data-tip="Tooltip text with spaces"><strong>bold<\/strong> and <em>italic<\/em><\/span> after\./u);
assert.doesNotMatch(inlineContainerHtml, blockedAttributes);
assert.doesNotMatch(inlineContainerHtml, /style=|href=|data-unknown=|javascript:/iu);

const inlineCompatibilityHtml = attrsMarkdown.render(
  '[link](/safe){.link} ![image](/safe.png){.image} [reference]{.reference} [named][reference]{.named} [reference][]{.collapsed} [^note]{.note}\n\n[reference]: /reference\n\n[^note]: footnote\n\n`[code]{.literal}` \\[escaped]{.escaped} [plain]\n\n[{漢字|かんじ}]{.ruby-wrapper}\n\n[adjacent]{.first}[containers]{.second}',
);
assert.match(inlineCompatibilityHtml, /<a href="\/safe" class="link">link<\/a>/u);
assert.match(inlineCompatibilityHtml, /<img src="\/safe.png" alt="image" class="image">/u);
for (const [name, label] of [["reference", "reference"], ["named", "named"], ["collapsed", "reference"]]) {
  assert.match(inlineCompatibilityHtml, new RegExp(`<a href="/reference" class="${name}">${label}</a>`, "u"));
}
assert.match(inlineCompatibilityHtml, /<sup class="footnote-ref"><a href="#fn1"/u);
assert.doesNotMatch(inlineCompatibilityHtml, /<span[^>]*class="note"/u);
assert.match(inlineCompatibilityHtml, /<code>\[code\]\{\.literal\}<\/code>/u);
assert.doesNotMatch(inlineCompatibilityHtml, /<span[^>]*class="(?:literal|escaped)"/u);
assert.match(inlineCompatibilityHtml, /\[plain\]/u);
assert.match(inlineCompatibilityHtml, /<span class="ruby-wrapper"><ruby>/u);
assert.match(inlineCompatibilityHtml, /<span class="first">adjacent<\/span><span class="second">containers<\/span>/u);

const rubyBoundaryTableHtml = sanitizeMarkdownHtml(attrsMarkdown.render(
  String.raw`| FM | Unicode |
| --- | --- |
| [[\|]{.font-abhaya-legacy} = [\|]{.font-abhaya-legacy .group-[&:is(:hover,:active)]:font-mono}]{.group} | {漢字\|かんじ} |`,
));
assert.match(rubyBoundaryTableHtml, /<td><span class="group"><span class="font-abhaya-legacy">\|<\/span> = <span class="font-abhaya-legacy group-\[&amp;:is\(:hover,:active\)\]:font-mono">\|<\/span><\/span><\/td>/u);
assert.match(rubyBoundaryTableHtml, /<td><ruby>漢字<rt>かんじ<\/rt><\/ruby><\/td>/u);
assert.equal((rubyBoundaryTableHtml.match(/<ruby>/gu) || []).length, 1);
assert.equal(
  attrsMarkdown.render("{plain} | after {漢字|かんじ}"),
  "<p>{plain} | after <ruby>漢字<rt>かんじ</rt></ruby></p>\n",
);
assert.equal(
  attrsMarkdown.render(String.raw`{字\}|じ} {字\|形|じけい}`),
  "<p><ruby>字}<rt>じ</rt></ruby> <ruby>字|形<rt>じけい</rt></ruby></p>\n",
);
const rubyWithFallback = new MarkdownIt().use(rubyPlugin, { rp: ["（", "）"] });
assert.equal(
  rubyWithFallback.render("{漢字|かん|じ}{**言葉**|ことば}"),
  "<p><ruby>漢<rp>（</rp><rt>かん</rt><rp>）</rp>字<rp>（</rp><rt>じ</rt><rp>）</rp></ruby><ruby><strong>言葉</strong><rp>（</rp><rt>ことば</rt><rp>）</rp></ruby></p>\n",
);

const tooltipHtml = sanitizeMarkdownHtml(
  attrsMarkdown.render(
    '**Hover**{.tooltip .tooltip-bottom .tooltip-info data-tip="Tooltip text" onclick="alert(1)" data-unknown="blocked"}\n\n<span class="tooltip" data-tip="&lt;img src=x&gt;">Safe text</span>',
  ),
);
assert.match(tooltipHtml, /<strong class="tooltip tooltip-bottom tooltip-info" data-tip="Tooltip text">Hover<\/strong>/u);
const tooltipNodes = [];
const collectTooltipNodes = (node) => {
  if (node.tagName) tooltipNodes.push(node);
  for (const child of node.childNodes || []) collectTooltipNodes(child);
};
collectTooltipNodes(parseHtmlFragment(tooltipHtml));
assert.ok(tooltipNodes.some((node) => node.attrs.some(
  ({ name, value }) => name === "data-tip" && value === "<img src=x>",
)));
assert.ok(tooltipNodes.every((node) =>
  node.tagName !== "img" && node.attrs.every(
    ({ name }) => !name.startsWith("on") && name !== "data-unknown",
  ),
));

const renderInput = `${safeHtml}${mathJaxHtml}${tooltipHtml}${inlineContainerHtml}`;
assert.equal(sanitizeMarkdownHtml(renderInput), renderInput);

const ssrApp = createSSRApp({
  render: () =>
    h(
      "article",
      null,
      renderHtmlFragment(parseHtmlFragment(renderInput)),
    ),
});
const ssrHtml = await renderToString(ssrApp);
assert.doesNotMatch(ssrHtml, blockedTags);
assert.doesNotMatch(ssrHtml, blockedAttributes);
assert.match(ssrHtml, /<mjx-container/u);
assert.match(ssrHtml, /<details open/u);
assert.match(ssrHtml, /data-tip="Tooltip text"/u);
assert.match(ssrHtml, /<span class="tooltip-content">标准 Unicode 文本 <code>Abhaya Libre<\/code><\/span>/u);

const renderLinkCase = (html, resolver = null) =>
  renderToString(
    createSSRApp({
      render: () => h("div", renderHtmlFragment(parseHtmlFragment(html), resolver)),
    }),
  );

// External link with multi-segment inline code must keep a single <code> element.
const codeLinkStandardHtml = await renderLinkCase(
  standard("[`kasunw22/sinhala-para-dict`](https://github.com/kasunw22/sinhala-para-dict)"),
);
assert.equal((codeLinkStandardHtml.match(/<code\b/gu) || []).length, 1);
assert.match(
  codeLinkStandardHtml,
  /<a href="https:\/\/github\.com\/kasunw22\/sinhala-para-dict"[^>]*class="markdown-inline-link"><span class="markdown-link-icon-group"><code><span class="markdown-link-text">kasunw22\/sinhala-para-dict<\/span><\/code><i class="ri-external-link-line[^"]*indent-0" aria-hidden="true"><\/i><\/span><\/a>/u,
);

// Reader links with both favicon and external icon must also keep a single <code> element.
const linkIconMarkdown = new MarkdownIt({ html: true })
  .use(MarkdownItBracketedSpans)
  .use(MarkdownItAttrs, { allowedAttributes: ["id", "class", "data-tip"] })
  .use(rubyPlugin, { rp: ["（", "）"] })
  .use(linkIconPlugin);
const mockLinkIconResolver = ({ tagName, key }) =>
  tagName === "markdown-link-icon"
    ? h("span", { key, "data-reader-link-icon": "", "aria-hidden": "true" })
    : undefined;

const codeLinkReaderHtml = await renderLinkCase(
  linkIconMarkdown.render("[`kasunw22/sinhala-para-dict`](https://github.com/kasunw22/sinhala-para-dict)"),
  mockLinkIconResolver,
);
assert.equal((codeLinkReaderHtml.match(/<code\b/gu) || []).length, 1);
assert.match(
  codeLinkReaderHtml,
  /<span class="markdown-link-icon-group"><span data-reader-link-icon aria-hidden="true"><\/span><code><span class="markdown-link-text">kasunw22\/sinhala-para-dict<\/span><\/code><i class="ri-external-link-line/u,
);

// Mixed text, formatting, punctuation, and boundary spaces around inline code.
for (const [source, expectedCodeCount] of [
  ["[参考仓库 `kasunw22/sinhala-para-dict`](https://github.com/kasunw22/sinhala-para-dict)", 1],
  ["[`kasunw22/sinhala-para-dict` 仓库](https://github.com/kasunw22/sinhala-para-dict)", 1],
  ["[**`kasunw22/sinhala-para-dict`**](https://github.com/kasunw22/sinhala-para-dict)", 1],
  ["[(`kasunw22/sinhala-para-dict`)](https://github.com/kasunw22/sinhala-para-dict)", 1],
  ["[ `kasunw22/sinhala-para-dict` ](https://github.com/kasunw22/sinhala-para-dict)", 1],
  ["[`foo-bar` 和 `baz-qux`](https://example.com)", 2],
]) {
  const rendered = await renderLinkCase(linkIconMarkdown.render(source), mockLinkIconResolver);
  assert.equal((rendered.match(/<code\b/gu) || []).length, expectedCodeCount, source);
}

const spacedCodeHtml = await renderLinkCase(
  '<a href="https://example.com"><code>  foo bar  </code></a>',
);
assert.equal((spacedCodeHtml.match(/<code\b/gu) || []).length, 1);
assert.match(spacedCodeHtml, /<code><span class="markdown-link-text">  foo bar  <\/span><\/code>/u);

const outerSpacedCodeHtml = await renderLinkCase(
  linkIconMarkdown.render("[ `kasunw22/sinhala-para-dict` ](https://github.com/kasunw22/sinhala-para-dict)"),
  mockLinkIconResolver,
);
assert.match(
  outerSpacedCodeHtml,
  /class="markdown-inline-link"> <span class="markdown-link-icon-group">.*<\/span> <\/a>/u,
);

const parenCodeHtml = await renderLinkCase(
  linkIconMarkdown.render("[(`kasunw22/sinhala-para-dict`)](https://github.com/kasunw22/sinhala-para-dict)"),
  mockLinkIconResolver,
);
assert.match(
  parenCodeHtml,
  /<span class="markdown-link-icon-group"><span data-reader-link-icon aria-hidden="true"><\/span><span class="markdown-link-text">\(<\/span><code><span class="markdown-link-text">kasunw22\/sinhala-para-dict<\/span><\/code><span class="markdown-link-text">\)<\/span><i class="ri-external-link-line/u,
);

// Other atomic/edge-decorated inline elements must not be split inside links.
const kbdLinkHtml = await renderLinkCase(
  linkIconMarkdown.render("[<kbd>Ctrl + Shift + P</kbd>](https://example.com)"),
  mockLinkIconResolver,
);
assert.equal((kbdLinkHtml.match(/<kbd\b/gu) || []).length, 1);
assert.match(kbdLinkHtml, /<span class="inline-block whitespace-nowrap[^"]*">.*<kbd><span class="markdown-link-text">Ctrl \+ Shift \+ P<\/span><\/kbd>.*<\/span>/u);

const rubyLinkHtml = await renderLinkCase(
  linkIconMarkdown.render("[{小森|コモリ}](https://example.com)"),
  mockLinkIconResolver,
);
assert.equal((rubyLinkHtml.match(/<ruby\b/gu) || []).length, 1);
assert.match(
  rubyLinkHtml,
  /<ruby><span class="markdown-link-text">小森<\/span><rp>（<\/rp><rt>コモリ<\/rt><rp>）<\/rp><\/ruby>/u,
);

const quoteLinkHtml = await renderLinkCase(
  linkIconMarkdown.render("[<q>hello world</q>](https://example.com)"),
  mockLinkIconResolver,
);
assert.equal((quoteLinkHtml.match(/<q\b/gu) || []).length, 1);
assert.match(quoteLinkHtml, /<span class="markdown-link-icon-group">.*<q><span class="markdown-link-text">hello world<\/span><\/q>/u);

const badgeLinkHtml = await renderLinkCase(
  linkIconMarkdown.render("[[Beta v2]{.badge}](https://example.com)"),
  mockLinkIconResolver,
);
assert.equal((badgeLinkHtml.match(/class="badge"/gu) || []).length, 1);

const mathLinkHtml = await renderLinkCase(
  mathMarkdown.render("[$a + b = c$](https://example.com)"),
);
assert.equal((mathLinkHtml.match(/<mjx-container\b/gu) || []).length, 1);
assert.doesNotMatch(mathLinkHtml, /<mjx-container[\s\S]*markdown-link-text[\s\S]*<\/mjx-container>/u);

// Plain & formatted text links keep existing atomic icon grouping and boundary spaces.
const formattedLinkHtml = await renderLinkCase(
  linkIconMarkdown.render("[ **Git**Hub 文档 ](https://github.com)"),
  mockLinkIconResolver,
);
assert.match(
  formattedLinkHtml,
  /class="markdown-inline-link"> <span class="inline-block whitespace-nowrap[^"]*"><span data-reader-link-icon aria-hidden="true"><\/span><strong><span class="markdown-link-text">Git<\/span><\/strong><span class="markdown-link-text">Hub<\/span><\/span><span class="markdown-link-text"> 文<\/span><span class="inline-block whitespace-nowrap[^"]*"><span class="markdown-link-text">档<\/span><i class="ri-external-link-line/u,
);

// Verify browser HTML parser adapter produces the same AST/serialization as parse5.
{
  const require = createRequire(import.meta.url);
  const ssgRequire = createRequire(require.resolve("vite-ssg/node"));
  const { JSDOM } = await import(pathToFileURL(ssgRequire.resolve("jsdom")).href);
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  const prevDocument = globalThis.document;
  globalThis.document = dom.window.document;
  try {
    const sample =
      '<div class="box"><a href="https://example.com" rel="noopener noreferrer">Link &amp; <code>x</code></a>' +
      '<img src="/img.webp" alt="A &quot;B&quot;"><svg viewBox="0 0 10 10"><use xlink:href="#MJX-1"></use></svg></div>';
    const ast = parseBrowserHtmlToAst(sample);
    assert.equal(ast.nodeName, "#document-fragment");
    const serialized = serializeBrowserAstToHtml(ast);
    assert.match(serialized, /href="https:\/\/example\.com"/u);
    assert.match(serialized, /xlink:href="#MJX-1"/u);
    assert.match(serialized, /viewBox="0 0 10 10"/u);
    assert.match(serialized, /alt="A &quot;B&quot;"/u);
    const frag = dom.window.document.createRange().createContextualFragment("<p>ok</p>");
    assert.equal(serializeBrowserAstToHtml(parseDomFragmentToAst(frag)), "<p>ok</p>");
  } finally {
    globalThis.document = prevDocument;
    dom.window.close();
  }
}

console.log("检查通过：正文中的不安全内容已被拦截，常规内容可正常渲染。");
