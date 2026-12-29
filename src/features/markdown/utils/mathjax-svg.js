let mathJaxPluginPromise;
let mathJaxRendererPromise;

const normalizeMathJaxDimensions = (html, xHeight) => {
  const ratio = Number.isFinite(xHeight) && xHeight > 0 ? xHeight : 0.5;
  return String(html).replace(
    /<(?:mjx-container|mjx-break|svg)\b[^>]*>/gu,
    (tag) =>
      tag.replace(
        /([+-]?(?:\d+(?:\.\d+)?|\.\d+))ex\b/giu,
        (_, value) => `${Number((Number(value) * ratio).toFixed(6))}em`,
      ),
  );
};

const decorateMathJaxSvg = (html, source, display, md, xHeight) => {
  const escapedSource = md.utils.escapeHtml(source);
  return normalizeMathJaxDimensions(html, xHeight)
    .replace(/<mjx-assistive-mml\b[\s\S]*?<\/mjx-assistive-mml>/gu, "")
    .replace(
      /<mjx-container\b/u,
      `<mjx-container data-reader-latex-source="${escapedSource}" data-reader-math-display="${display ? "true" : "false"}" aria-label="${escapedSource}"`,
    );
};

const isEscapedAt = (src, pos) => {
  let backslashes = 0;
  for (let i = pos - 1; i >= 0 && src.charCodeAt(i) === 92; i--) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
};

const createInlineDisplayMathRule = (open, close) => (state, silent) => {
  const { src, pos } = state;
  if (!src.startsWith(open, pos) || isEscapedAt(src, pos)) return false;

  let search = pos + open.length;
  let end = -1;
  while ((search = src.indexOf(close, search)) !== -1) {
    if (!isEscapedAt(src, search)) {
      end = search;
      break;
    }
    search += 1;
  }
  if (end === -1) return false;

  const content = src.slice(pos + open.length, end).trim();
  if (!content) return false;

  if (!silent) {
    const token = state.push("math_block", "math", 0);
    token.markup = open;
    token.content = content;
  }
  state.pos = end + close.length;
  return true;
};

const addInlineDisplayMathRules = (md) => {
  md.inline.ruler.before(
    "escape",
    "math_inline_double_dollar",
    createInlineDisplayMathRule("$$", "$$"),
  );
  md.inline.ruler.before(
    "escape",
    "math_inline_double_bracket",
    createInlineDisplayMathRule("\\[", "\\]"),
  );
};

const addReaderMetadata = (md, xHeight) => {
  const inlineRenderer = md.renderer.rules.math_inline;
  const blockRenderer = md.renderer.rules.math_block;

  md.renderer.rules.math_inline = (tokens, index, options, env, self) =>
    decorateMathJaxSvg(
      inlineRenderer(tokens, index, options, env, self),
      tokens[index].content,
      false,
      md,
      xHeight,
    );
  md.renderer.rules.math_block = (tokens, index, options, env, self) =>
    decorateMathJaxSvg(
      blockRenderer(tokens, index, options, env, self),
      tokens[index].content,
      true,
      md,
      xHeight,
    );
};

export const loadMathJaxPlugin = async () => {
  if (mathJaxPluginPromise) return mathJaxPluginPromise;

  mathJaxPluginPromise = Promise.all([
    import("@mdit/plugin-mathjax"),
    import("@mathjax/mathjax-newcm-font/js/svg/dynamic/calligraphic.js"),
  ])
    .then(async ([{ createMathjaxInstance, mathjax }]) => {
      const instance = await createMathjaxInstance({
        output: "svg",
        delimiters: "all",
        svg: {
          fontCache: "local",
        },
      });
      if (!instance) throw new Error("无法创建 MathJax SVG 实例");

      const font = instance.documentOptions.OutputJax.font;
      font.constructor.dynamicFiles.calligraphic.setup(font);
      const xHeight = Number(font.params.x_height);

      return (md) => {
        mathjax(md, instance);
        addInlineDisplayMathRules(md);
        addReaderMetadata(md, xHeight);
      };
    })
    .catch((error) => {
      mathJaxPluginPromise = null;
      throw error;
    });

  return mathJaxPluginPromise;
};

export const loadMathJaxRenderer = async () => {
  if (mathJaxRendererPromise) return mathJaxRendererPromise;

  mathJaxRendererPromise = Promise.all([
    import("markdown-it"),
    loadMathJaxPlugin(),
  ])
    .then(([{ default: MarkdownIt }, plugin]) => {
      const md = new MarkdownIt({ html: false });
      md.use(plugin);
      return (source, display = false) => {
        const rule = display
          ? md.renderer.rules.math_block
          : md.renderer.rules.math_inline;
        if (!rule) return "";
        return rule([{ content: source }], 0, md.options, {}, md.renderer);
      };
    })
    .catch((error) => {
      mathJaxRendererPromise = null;
      throw error;
    });

  return mathJaxRendererPromise;
};
