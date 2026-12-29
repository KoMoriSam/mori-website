const VALID_ALIGNMENTS = new Set(["left", "center", "right"]);

function isEscaped(text, index) {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text.charCodeAt(i) === 92; i--) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function splitTableCells(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !isEscaped(trimmed, trimmed.length - 1)) {
    trimmed = trimmed.slice(0, -1);
  }

  const cells = [];
  let start = 0;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed.charCodeAt(i) === 124 && !isEscaped(trimmed, i)) {
      cells.push(trimmed.slice(start, i).replace(/\\\|/g, "|").trim());
      start = i + 1;
    }
  }
  cells.push(trimmed.slice(start).replace(/\\\|/g, "|").trim());
  return cells;
}

function escapeTableCell(value) {
  const normalized = String(value ?? "")
    .replace(/\r?\n/g, "<br>")
    .trim();
  let out = "";
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === "|" && !isEscaped(normalized, i)) {
      out += "\\|";
    } else {
      out += ch;
    }
  }
  return out;
}

function parseAlignmentCell(cell) {
  const trimmed = cell.trim();
  const left = trimmed.startsWith(":");
  const right = trimmed.endsWith(":");
  if (left && right) return "center";
  if (right) return "right";
  return "left";
}

function formatAlignmentCell(align) {
  if (align === "center") return ":---:";
  if (align === "right") return "---:";
  return "---";
}

export function parseMarkdownTable(raw) {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return null;

  const rawHeaders = splitTableCells(lines[0]);
  const rawAligns = splitTableCells(lines[1]).map(parseAlignmentCell);
  const rawRows = lines.slice(2).map(splitTableCells);

  const colCount = Math.max(
    1,
    rawHeaders.length,
    rawAligns.length,
    ...rawRows.map((row) => row.length),
  );

  const padRow = (cells) =>
    Array.from({ length: colCount }, (_, idx) => cells[idx] ?? "");
  const alignments = Array.from(
    { length: colCount },
    (_, idx) => rawAligns[idx] ?? "left",
  );

  return {
    headers: padRow(rawHeaders),
    alignments,
    rows: rawRows.map(padRow),
  };
}

export function serializeMarkdownTable(model) {
  const colCount = Math.max(1, model.headers.length);
  const formatRow = (cells) => {
    const parts = Array.from({ length: colCount }, (_, idx) =>
      escapeTableCell(cells[idx] ?? ""),
    );
    return `| ${parts.join(" | ")} |`;
  };
  const alignLine = `| ${Array.from({ length: colCount }, (_, idx) =>
    formatAlignmentCell(model.alignments[idx] ?? "left"),
  ).join(" | ")} |`;

  return [
    formatRow(model.headers),
    alignLine,
    ...model.rows.map(formatRow),
  ].join("\n");
}

export function getTableRowCount(model) {
  return 1 + model.rows.length;
}

export function getTableCell(model, rowIdx, colIdx) {
  if (rowIdx === 0) return model.headers[colIdx] ?? "";
  return model.rows[rowIdx - 1]?.[colIdx] ?? "";
}

export function setTableCell(model, rowIdx, colIdx, value) {
  const nextValue = String(value ?? "");
  if (rowIdx === 0) {
    const headers = [...model.headers];
    headers[colIdx] = nextValue;
    return { ...model, headers };
  }
  const bodyIdx = rowIdx - 1;
  if (bodyIdx < 0 || bodyIdx >= model.rows.length) return model;
  const rows = model.rows.map((row, idx) => {
    if (idx !== bodyIdx) return row;
    const nextRow = [...row];
    nextRow[colIdx] = nextValue;
    return nextRow;
  });
  return { ...model, rows };
}

export function insertTableRow(model, rowIdx, position = "below") {
  const emptyRow = Array.from({ length: model.headers.length }, () => "");
  const bodyInsertIdx =
    rowIdx === 0
      ? 0
      : position === "above"
        ? Math.max(0, rowIdx - 1)
        : Math.min(model.rows.length, rowIdx);
  const rows = [
    ...model.rows.slice(0, bodyInsertIdx),
    emptyRow,
    ...model.rows.slice(bodyInsertIdx),
  ];
  return {
    model: { ...model, rows },
    focusRow: bodyInsertIdx + 1,
  };
}

export function deleteTableRow(model, rowIdx) {
  if (rowIdx <= 0 || rowIdx > model.rows.length) return null;
  const bodyIdx = rowIdx - 1;
  const rows = model.rows.filter((_, idx) => idx !== bodyIdx);
  const focusRow = Math.min(rowIdx, rows.length);
  return {
    model: { ...model, rows },
    focusRow,
  };
}

function moveArrayItem(arr, fromIdx, toIdx) {
  const next = [...arr];
  const [item] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, item);
  return next;
}

export function reorderTableRow(model, fromRowIdx, toRowIdx) {
  if (
    fromRowIdx <= 0 ||
    toRowIdx <= 0 ||
    fromRowIdx > model.rows.length ||
    toRowIdx > model.rows.length ||
    fromRowIdx === toRowIdx
  ) {
    return null;
  }
  return {
    model: {
      ...model,
      rows: moveArrayItem(model.rows, fromRowIdx - 1, toRowIdx - 1),
    },
    focusRow: toRowIdx,
  };
}

export function moveTableRow(model, rowIdx, delta) {
  return reorderTableRow(model, rowIdx, rowIdx + delta);
}

export function duplicateTableRow(model, rowIdx) {
  const source = rowIdx === 0 ? model.headers : model.rows[rowIdx - 1];
  if (!source) return null;
  const copy = [...source];
  const insertIdx = rowIdx === 0 ? 0 : rowIdx;
  const rows = [
    ...model.rows.slice(0, insertIdx),
    copy,
    ...model.rows.slice(insertIdx),
  ];
  return {
    model: { ...model, rows },
    focusRow: insertIdx + 1,
  };
}

export function insertTableColumn(model, colIdx, position = "right") {
  const insertAt = Math.max(
    0,
    Math.min(model.headers.length, position === "left" ? colIdx : colIdx + 1),
  );
  const insertIn = (arr, item) => [
    ...arr.slice(0, insertAt),
    item,
    ...arr.slice(insertAt),
  ];
  return {
    model: {
      headers: insertIn(model.headers, ""),
      alignments: insertIn(model.alignments, "left"),
      rows: model.rows.map((row) => insertIn(row, "")),
    },
    focusCol: insertAt,
  };
}

export function deleteTableColumn(model, colIdx) {
  if (model.headers.length <= 1) return null;
  if (colIdx < 0 || colIdx >= model.headers.length) return null;
  const drop = (arr) => arr.filter((_, idx) => idx !== colIdx);
  return {
    model: {
      headers: drop(model.headers),
      alignments: drop(model.alignments),
      rows: model.rows.map(drop),
    },
    focusCol: Math.min(colIdx, model.headers.length - 2),
  };
}

export function reorderTableColumn(model, fromColIdx, toColIdx) {
  const colCount = model.headers.length;
  if (
    fromColIdx < 0 ||
    toColIdx < 0 ||
    fromColIdx >= colCount ||
    toColIdx >= colCount ||
    fromColIdx === toColIdx
  ) {
    return null;
  }
  return {
    model: {
      headers: moveArrayItem(model.headers, fromColIdx, toColIdx),
      alignments: moveArrayItem(model.alignments, fromColIdx, toColIdx),
      rows: model.rows.map((row) => moveArrayItem(row, fromColIdx, toColIdx)),
    },
    focusCol: toColIdx,
  };
}

export function moveTableColumn(model, colIdx, delta) {
  return reorderTableColumn(model, colIdx, colIdx + delta);
}

export function setTableColumnAlignment(model, colIdx, align) {
  if (!VALID_ALIGNMENTS.has(align)) return model;
  if (colIdx < 0 || colIdx >= model.alignments.length) return model;
  if (model.alignments[colIdx] === align) return model;
  const alignments = [...model.alignments];
  alignments[colIdx] = align;
  return { ...model, alignments };
}

export function applyTabularPaste(model, startRow, startCol, clipboardText) {
  if (!clipboardText || (!clipboardText.includes("\t") && !clipboardText.includes("\n"))) {
    return null;
  }
  const rawLines = clipboardText.replace(/\r\n/g, "\n").split("\n");
  while (rawLines.length > 1 && rawLines.at(-1) === "") {
    rawLines.pop();
  }
  const grid = rawLines.map((line) => line.split("\t"));
  if (grid.length === 1 && grid[0].length === 1) return null;

  const neededCols = Math.max(
    model.headers.length,
    startCol + Math.max(...grid.map((r) => r.length)),
  );
  const neededBodyRows = Math.max(
    model.rows.length,
    startRow + grid.length - 1,
  );

  const pad = (arr, fill) =>
    Array.from({ length: neededCols }, (_, idx) => arr[idx] ?? fill);

  const headers = pad(model.headers, "");
  const alignments = pad(model.alignments, "left");
  const rows = Array.from({ length: neededBodyRows }, (_, idx) =>
    pad(model.rows[idx] ?? [], ""),
  );

  for (let r = 0; r < grid.length; r++) {
    const targetRow = startRow + r;
    for (let c = 0; c < grid[r].length; c++) {
      const targetCol = startCol + c;
      const value = grid[r][c].trim();
      if (targetRow === 0) {
        headers[targetCol] = value;
      } else {
        rows[targetRow - 1][targetCol] = value;
      }
    }
  }

  return {
    model: { headers, alignments, rows },
    endRow: startRow + grid.length - 1,
    endCol: startCol + grid.at(-1).length - 1,
  };
}

export function locateTableCellInSource(raw, offsetInTable) {
  const model = parseMarkdownTable(raw);
  if (!model) return null;

  const clampedOffset = Math.max(0, Math.min(offsetInTable, raw.length));
  const before = raw.slice(0, clampedOffset);
  const lineIdx = before.split("\n").length - 1;
  const lineStart = before.lastIndexOf("\n") + 1;
  const lineEndRaw = raw.indexOf("\n", lineStart);
  const lineEnd = lineEndRaw === -1 ? raw.length : lineEndRaw;
  const lineText = raw.slice(lineStart, lineEnd);
  const colOffset = clampedOffset - lineStart;

  const trimmedStart = lineText.length - lineText.trimStart().length;
  const hasLeadingPipe = lineText[trimmedStart] === "|";
  const scanStart = hasLeadingPipe ? trimmedStart + 1 : trimmedStart;

  let colIdx = 0;
  for (let i = scanStart; i < Math.min(colOffset, lineText.length); i++) {
    if (lineText.charCodeAt(i) === 124 && !isEscaped(lineText, i)) {
      colIdx += 1;
    }
  }

  const rowIdx = lineIdx <= 1 ? 0 : Math.min(lineIdx - 1, model.rows.length);
  return {
    model,
    rowIdx,
    colIdx: Math.max(0, Math.min(colIdx, model.headers.length - 1)),
  };
}
