const INLINE_WRAPPERS = {
  bold: [["**", "**"], ["__", "__"]],
  italic: [["_", "_"], ["*", "*"]],
  strike: [["~~", "~~"]],
  highlight: [["==", "=="]],
  math: [["$", "$"]],
};
const SIMPLE_PREFIX_INLINE = {
  mention: ["@", ""],
};
const LINE_PREFIXES = {
  heading: () => "## ",
  quote: () => "> ",
  bullet: () => "- ",
  ordered: (index) => `${index + 1}. `,
  task: () => "- [ ] ",
};
const HEADING_LEVELS = {
  heading1: "# ",
  heading2: "## ",
  heading3: "### ",
};
const BLOCK_PREFIX_RE = /^(?:[ \t]*)(?:#{1,6}[ \t]+|>[ \t]?|(?:[-*+][ \t]+(?:\[[^\]]\][ \t]+)?|\d+\.[ \t]+))/;

function toggleInlineWrapper(source, start, end, variants) {
  const selected = source.slice(start, end);

  for (const [before, after] of variants) {
    if (
      before &&
      after &&
      start >= before.length &&
      source.slice(start - before.length, start) === before &&
      source.slice(end, end + after.length) === after
    ) {
      return {
        start: start - before.length,
        end: end + after.length,
        text: selected,
        selectionStart: start - before.length,
        selectionEnd: end - before.length,
      };
    }
    if (
      before &&
      after &&
      selected.length >= before.length + after.length &&
      selected.startsWith(before) &&
      selected.endsWith(after)
    ) {
      const inner = selected.slice(before.length, selected.length - after.length);
      return {
        start,
        end,
        text: inner,
        selectionStart: start,
        selectionEnd: start + inner.length,
      };
    }
  }

  const [before, after] = variants[0];
  return {
    start,
    end,
    text: before + selected + after,
    selectionStart: start + before.length,
    selectionEnd: start + before.length + selected.length,
  };
}

function toggleInlineCode(source, start, end) {
  const selected = source.slice(start, end);
  if (
    start > 0 &&
    source[start - 1] === "`" &&
    source[end] === "`" &&
    source[start - 2] !== "`" &&
    source[end + 1] !== "`"
  ) {
    return {
      start: start - 1,
      end: end + 1,
      text: selected,
      selectionStart: start - 1,
      selectionEnd: end - 1,
    };
  }
  const wrapped = /^(`+)([\s\S]+?)\1$/.exec(selected);
  if (wrapped) {
    const inner = wrapped[2].replace(/^ (.+) $/, "$1");
    return {
      start,
      end,
      text: inner,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }
  const longest = Math.max(
    0,
    ...[...selected.matchAll(/`+/g)].map(([run]) => run.length),
  );
  const fence = "`".repeat(longest + 1);
  const space = longest ? " " : "";
  return {
    start,
    end,
    text: fence + space + selected + space + fence,
    selectionStart: start + fence.length + space.length,
    selectionEnd: start + fence.length + space.length + selected.length,
  };
}

function stripInlineFormatting(text) {
  return text
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/(\*\*|__|~~|==)(?=\S)([\s\S]*?\S)\1/g, "$2")
    .replace(/(?<!\*)\*(?=\S)([^*\n]+?)(?<=\S)\*(?!\*)/g, "$1")
    .replace(/(?<!_)_(?=\S)([^_\n]+?)(?<=\S)_(?!_)/g, "$1")
    .replace(/\[([^\]\n]+)\]\([^)\n]+\)/g, "$1");
}

function transformLines(source, start, end, mapper) {
  const lineStart = source.slice(0, start).lastIndexOf("\n") + 1;
  const lineEndIdx = source.indexOf("\n", end);
  const lineEnd = lineEndIdx === -1 ? source.length : lineEndIdx;
  const block = source.slice(lineStart, lineEnd);
  const lines = block.split("\n");
  const next = lines.map(mapper).join("\n");
  return {
    start: lineStart,
    end: lineEnd,
    text: next,
    selectionStart: lineStart + next.length,
    selectionEnd: lineStart + next.length,
  };
}

export function editMarkdown(action, source, start, end) {
  const selected = source.slice(start, end);
  const replace = (text, offset = text.length, length = 0) => ({
    start,
    end,
    text,
    selectionStart: start + offset,
    selectionEnd: start + offset + length,
  });

  if (Object.hasOwn(INLINE_WRAPPERS, action)) {
    return toggleInlineWrapper(source, start, end, INLINE_WRAPPERS[action]);
  }
  if (Object.hasOwn(SIMPLE_PREFIX_INLINE, action)) {
    const [before, after] = SIMPLE_PREFIX_INLINE[action];
    return replace(before + selected + after, before.length, selected.length);
  }
  if (action === "clearFormat") {
    if (!selected) return null;
    const cleaned = stripInlineFormatting(selected);
    return replace(cleaned, 0, cleaned.length);
  }
  if (action === "link" || action === "image") {
    const label = (action === "image" ? "!" : "") + "[" + selected + "]";
    return selected
      ? replace(label + "(https://)", label.length + 1, 8)
      : replace(label + "(https://)", label.length - 1);
  }
  if (Object.hasOwn(HEADING_LEVELS, action)) {
    const prefix = HEADING_LEVELS[action];
    return transformLines(source, start, end, (line) => {
      const stripped = line.replace(/^[ \t]*#{1,6}[ \t]+/, "");
      return line.trimStart().startsWith(prefix) ? stripped : prefix + stripped;
    });
  }
  if (action === "paragraph") {
    return transformLines(source, start, end, (line) =>
      line.replace(BLOCK_PREFIX_RE, ""),
    );
  }
  if (Object.hasOwn(LINE_PREFIXES, action)) {
    const lineStart = source.slice(0, start).lastIndexOf("\n") + 1;
    const prefix = LINE_PREFIXES[action];
    const lines = source.slice(lineStart, end).split("\n");
    if (lines.length > 1 && !lines.at(-1)) lines.pop();
    const text = lines.map((line, index) => prefix(index) + line).join("\n");
    const trailing =
      source[end - 1] === "\n" && selected.endsWith("\n") ? "\n" : "";
    return {
      start: lineStart,
      end,
      text: text + trailing,
      selectionStart: lineStart + text.length + trailing.length,
      selectionEnd: lineStart + text.length + trailing.length,
    };
  }
  if (action === "code" || action === "codeBlock") {
    if (action === "code" && !selected.includes("\n")) {
      return toggleInlineCode(source, start, end);
    }
    const longest = Math.max(
      0,
      ...[...selected.matchAll(/`+/g)].map(([run]) => run.length),
    );
    const fence = "`".repeat(Math.max(3, longest + 1));
    const before =
      (start && !source.slice(0, start).endsWith("\n") ? "\n\n" : "") +
      fence +
      "\n";
    return replace(
      before + selected + "\n" + fence + "\n",
      before.length,
      selected.length,
    );
  }
  const before = start && !source.slice(0, start).endsWith("\n\n") ? "\n\n" : "";
  if (action === "table") {
    const cell = selected.replaceAll("|", "\\|").replace(/\s+/gu, " ").trim();
    return replace(
      before + `| ${cell} |  |\n| --- | --- |\n|  |  |\n`,
      before.length + 2,
      cell.length,
    );
  }
  if (action === "details") {
    const content = selected
      .split("\n")
      .map((line) => "> " + line)
      .join("\n");
    return replace(
      before + "> [!NOTE]-\n" + content + "\n",
      before.length + 13,
      content.length - 2,
    );
  }
  if (action === "hr") {
    const after = source.slice(end).startsWith("\n\n") ? "" : "\n\n";
    return replace(before + "---" + after);
  }
  return null;
}
