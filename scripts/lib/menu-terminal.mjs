import { emitKeypressEvents } from "node:readline";
import { createInterface } from "node:readline/promises";
import { styleText, stripVTControlCharacters } from "node:util";
import { resolve, dirname, basename } from "node:path";
import { readdirSync } from "node:fs";
import { stat } from "node:fs/promises";

const { stdin, stdout } = process;
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const wide = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Extended_Pictographic}\p{Regional_Indicator}\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6]/u;
const clean = text => stripVTControlCharacters(String(text)).replace(/[\x00-\x1f\x7f]/g, " ");
const clusterWidth = cluster => /^\p{Mark}+$/u.test(cluster) ? 0 : wide.test(cluster) || cluster.includes("\uFE0F") ? 2 : 1;
export const width = text => [...segmenter.segment(clean(text))].reduce((sum, { segment }) => sum + clusterWidth(segment), 0);
export function fit(text, columns) {
  text = clean(text);
  if (width(text) <= columns) return text;
  if (columns < 1) return "";
  let result = "", used = 0;
  for (const { segment } of segmenter.segment(text)) {
    used += clusterWidth(segment);
    if (used >= columns) break;
    result += segment;
  }
  return result + "…";
}
function wrap(text, columns) {
  const lines = [];
  let line = "", used = 0;
  for (const { segment } of segmenter.segment(clean(text))) {
    const size = clusterWidth(segment);
    if (line && used + size > columns) { lines.push(line); line = ""; used = 0; }
    line += segment;
    used += size;
  }
  if (line) lines.push(line);
  return lines;
}
const paint = (style, text) => styleText(style, text, { stream: stdout });
const pad = (text, length) => text + " ".repeat(Math.max(0, length - width(text)));
export const interactive = Boolean(stdin.isTTY && stdout.isTTY );
export let exiting = false;
let activeScreen = false;
let previousRaw = false;

function openScreen() {
  if (activeScreen) return;
  previousRaw = Boolean(stdin.isRaw);
  stdin.setRawMode(true);
  stdin.resume();
  stdout.write("\x1b[?1049h\x1b[?25l");
  activeScreen = true;
}
export function closeScreen() {
  if (!activeScreen) return;
  activeScreen = false;
  stdout.write("\x1b[?25h\x1b[?1049l");
  try { stdin.setRawMode(previousRaw); }
  catch (error) { if (error.code !== "EPIPE") throw error; exiting = true; }
  finally { stdin.pause(); }
}

export function choose(title, options, { state = { selected: 0, offset: 0 }, context = [], multiple = false, search = false, refresh } = {}) {
  if (stdin.readableEnded) { exiting = true; return Promise.resolve(null); }
  if (!options.length) return Promise.resolve(null);
  if (process.env.TERM === "dumb") return plainChoose(title, options, { state, context, multiple, search });
  state.selected = Math.max(0, Math.min(state.selected, options.length - 1));
  const marked = new Set();
  return new Promise(done => {
    emitKeypressEvents(stdin);
    let page = 1, help = false, finished = false;
    const toggle = () => marked.has(state.selected) ? marked.delete(state.selected) : marked.add(state.selected);
    function render() {
      const columns = Math.max(1, (stdout.columns || 80) - 1);
      const rows = Math.max(3, stdout.rows || 24);
      const wideLayout = columns >= 76;
      const header = [paint("bold", fit(title, columns))];
      const info = typeof context === "function" ? context() : context;
      if (rows > 8) for (const line of info.flatMap(value => wrap(value, columns)).slice(0, Math.min(5, rows - 8))) header.push(paint("dim", fit(line, columns)));
      const footer = help ? "Home/End 首尾  PgUp/PgDn 翻页  1–9 定位  ← 返回" :
        (multiple ? "Space 多选  Enter 确认" : "↑ ↓ 选择  Enter 确认") + (search ? "  / 搜索" : "") + "  ? 帮助  Esc 返回";
      const selectedItem = options[state.selected];
      const showDetails = rows >= 8 && (!wideLayout || help || width(selectedItem.hint || "") > columns - 38);
      const detailLines = showDetails ? wrap(width(selectedItem.label) > (wideLayout ? 29 : columns - 5) ? selectedItem.label + " · " + (selectedItem.hint || "") : selectedItem.hint || selectedItem.label, columns).slice(0, Math.max(1, Math.min(help ? 5 : 2, rows - header.length - 3))) : [];
      const details = detailLines.length;
      page = Math.max(1, rows - header.length - details - 2);
      state.offset = Math.max(0, Math.min(state.offset, Math.max(0, options.length - page)));
      if (state.selected < state.offset) state.offset = state.selected;
      if (state.selected >= state.offset + page) state.offset = state.selected - page + 1;
      const lines = [...header];
      const labelWidth = wideLayout ? Math.min(30, Math.floor(columns * .44)) : columns - 5;
      for (let index = state.offset; index < Math.min(state.offset + page, options.length); index++) {
        const item = options[index], active = index === state.selected;
        const prefix = (active ? "▸" : " ") + " " + (multiple ? (marked.has(index) ? "☑ " : "☐ ") : index < 9 ? (index + 1) + " " : "  ");
        const label = pad(fit(item.label, Math.max(1, labelWidth - 1)), labelWidth);
        let line = prefix + label;
        if (wideLayout) line += "  " + fit(item.hint || "", Math.max(0, columns - width(line) - 2));
        lines.push(active ? paint(["bold", "cyan"], fit(line, columns)) : fit(line, columns));
      }
      for (const line of detailLines) lines.push(paint("dim", fit(line, columns)));
      lines.push(paint("dim", fit((state.selected + 1) + "/" + options.length + "  " + footer, columns)));
      stdout.write("\x1b[H\x1b[2J" + lines.slice(0, rows).join("\r\n"));
    }
    function finish(value) {
      if (finished) return;
      finished = true;
      stdin.off("keypress", keypress);
      stdin.off("end", end);
      stdout.off("resize", render);
      process.off("SIGTERM", terminate);
      done(value);
    }
    function terminate() { exiting = true; finish(null); }
    const end = () => terminate();
    function keypress(_, key) {
      if (!key) return;
      if (key.ctrl && key.name === "c") return terminate();
      if (["escape", "left"].includes(key.name)) return finish(null);
      if (key.sequence === "/" && search) return finish({ search: true });
      if (key.sequence === "?") { help = !help; render(); return; }
      if (["return", "enter"].includes(key.name) || key.name === "right" && !multiple) {
        return finish(multiple ? [...marked].sort((a,b) => a-b).map(index => options[index]) : options[state.selected]);
      }
      if (multiple && key.name === "space") toggle();
      else if (key.name === "up") state.selected = (state.selected - 1 + options.length) % options.length;
      else if (key.name === "down") state.selected = (state.selected + 1) % options.length;
      else if (key.name === "home") state.selected = 0;
      else if (key.name === "end") state.selected = options.length - 1;
      else if (key.name === "pageup") state.selected = Math.max(0, state.selected - page);
      else if (key.name === "pagedown") state.selected = Math.min(options.length - 1, state.selected + page);
      else if (/^[1-9]$/.test(key.sequence || "") && Number(key.sequence) <= options.length) state.selected = Number(key.sequence) - 1;
      else return;
      render();
    }
    openScreen();
    stdin.on("keypress", keypress);
    stdin.once("end", end);
    stdout.on("resize", render);
    process.once("SIGTERM", terminate);
    render();
    refresh?.then(() => { if (!finished) render(); });
  });
}

function completePath(line) {
  const value = line.replace(/^["']/, "");
  const endsInSlash = /[\\/]$/.test(value);
  const directory = endsInSlash ? value : dirname(value), name = endsInSlash ? "" : basename(value);
  try {
    const items = readdirSync(resolve(directory), { withFileTypes: true });
    return [items.filter(item => item.name.toLowerCase().startsWith(name.toLowerCase()))
      .map(item => resolve(directory, item.name) + (item.isDirectory() ? "/" : "")), line];
  } catch { return [[], line]; }
}

async function plainChoose(title, options, { state, context, multiple, search }) {
  console.log("\n" + title);
  for (const line of typeof context === "function" ? context() : context) console.log(line);
  options.forEach((item, i) => console.log((i + 1) + ". " + item.label + (item.hint ? " · " + item.hint : "")));
  const answer = await prompt(multiple ? "输入多个编号（逗号分隔，0 使用默认）" : "输入编号" + (search ? "，/ 搜索" : ""));
  if (!answer) return null;
  if (answer === "/" && search) return { search: true };
  if (multiple) return [...new Set(answer.split(/[,，\s]+/).map(value => Number(value) - 1))].map(index => options[index]).filter(Boolean);
  if (!options[Number(answer) - 1]) return null;
  state.selected = Number(answer) - 1;
  return options[state.selected];
}

export async function prompt(label, { file = false } = {}) {
  closeScreen();
  const input = createInterface({ input: stdin, output: stdout, terminal: process.env.TERM !== "dumb", completer: file ? completePath : undefined });
  const controller = new AbortController();
  const escape = (_, key) => { if (key?.name === "escape") controller.abort(); };
  stdin.on("keypress", escape);
  input.once("SIGINT", () => controller.abort());
  input.once("close", () => controller.abort());
  try { return (await input.question(label + "（留空返回） ", { signal: controller.signal })).trim(); }
  catch (error) { if (error.name !== "AbortError" && error.code !== "ERR_USE_AFTER_CLOSE") throw error; return ""; }
  finally { stdin.off("keypress", escape); input.close(); }
}
export async function filePrompt(label, extension) {
  while (true) {
    const answer = await prompt(label, { file: true });
    if (!answer) return null;
    const file = resolve(answer.replace(/^(['"])(.*)\1$/u, "$2"));
    const info = await stat(file).catch(error => {
      if (["ENOENT", "ENOTDIR"].includes(error.code)) return null;
      throw error;
    });
    if (info?.isFile() && extension.test(file)) return file;
    console.log("请选择存在的有效文件。");
  }
}
export const statusText = status => paint(({ passed: "green", failed: "red", partial: "yellow", cancelled: "dim", skipped: "dim" })[status], ({ passed: "✓ 完成", failed: "× 失败", partial: "！部分完成", cancelled: "– 已取消", skipped: "– 跳过" })[status]);
