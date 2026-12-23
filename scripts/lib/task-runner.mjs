import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { run } from "./commands.mjs";

const HISTORY = ".tmp/menu-history.json";

export async function taskHistory() {
  try {
    const history = JSON.parse(await readFile(HISTORY, "utf8"));
    if (!Array.isArray(history)) throw new Error("操作记录格式无效");
    return history.filter(item => item && ["passed", "partial", "failed", "cancelled"].includes(item.status) && typeof item.task === "string");
  } catch (error) {
    if (error.code !== "ENOENT") console.warn(`无法读取操作记录：${error.message}`);
    return [];
  }
}

export const step = (label, command) => ({ label, command });
export const commandText = (command) => command.map((arg) => /\s/u.test(arg) ? JSON.stringify(arg) : arg).join(" ");

export async function executeTask(task, steps, { command = run, record = false, continueOnError = false } = {}) {
  const start = Date.now();
  const results = [];
  let interrupted = false;
  const controller = new AbortController();
  const interrupt = () => { interrupted = true; controller.abort(); };
  process.on("SIGINT", interrupt);
  try {
    for (const [index, phase] of steps.entries()) {
      if (interrupted || phase.requires !== undefined && results[phase.requires]?.status !== "passed" || !continueOnError && !phase.continueAfterFailure && results.some(({ status }) => status === "failed")) {
        results.push({ label: phase.label, status: "skipped" });
        continue;
      }
      const started = Date.now();
      console.log(`\n[${index + 1}/${steps.length}] ${phase.label}`);
      try {
        const outcome = phase.command ? await command(phase.command, { signal: controller.signal }) : await phase.run();
        if (outcome?.cancelled) interrupted = true;
        if (outcome?.partial) throw new Error(outcome.message);
        results.push({ label: phase.label, status: interrupted ? "cancelled" : "passed", elapsed: Date.now() - started });
        console.log((interrupted ? "– 已取消" : "✓ 完成") + " · " + ((Date.now() - started) / 1000).toFixed(1) + "s");
      } catch (error) {
        const cancelled = interrupted || error.signal === "SIGINT" || error.exitCode === 130;
        results.push({ label: phase.label, status: cancelled ? "cancelled" : "failed", elapsed: Date.now() - started, error: error.message, exitCode: error.exitCode });
        console.error(error.message);
        if (cancelled) interrupted = true;
      }
    }
  } finally {
    process.off("SIGINT", interrupt);
  }
  const passed = results.filter(({ status }) => status === "passed").length;
  const failed = results.filter(({ status }) => status === "failed").length;
  const attemptedWrite = task.risk === "write" && results.some((result, index) => ["passed", "failed"].includes(result.status) && steps[index].mutates !== false);
  const partial = task.risk === "write" ? attemptedWrite : passed > 0;
  const status = interrupted ? "cancelled" : failed ? (partial ? "partial" : "failed") : "passed";
  const result = { task: task.id, environment: task.environment, version: task.version, commit: task.commit, time: new Date(start).toISOString(), elapsed: Date.now() - start, status, results };
  if (record) {
    try {
      const history = await taskHistory();
      await mkdir(".tmp", { recursive: true });
      // Only persist outcomes and timing, never arguments, logs or error text.
      const temporary = HISTORY + "." + process.pid + ".tmp";
      await writeFile(temporary, JSON.stringify([{ ...result, results: results.map(({ label, status, elapsed }) => ({ label, status, elapsed })) }, ...history].slice(0, 40)));
      await rename(temporary, HISTORY);
    } catch (error) {
      console.warn(`无法保存操作记录：${error.message}`);
    }
  }
  return result;
}
