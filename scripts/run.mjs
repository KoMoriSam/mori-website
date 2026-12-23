import { cliText, findTask, registry, taskPlan } from "./lib/task-registry.mjs";
import { commandText, executeTask } from "./lib/task-runner.mjs";

const helpFlags = new Set(["--help", "-h"]);
const helpCommands = new Set(["help", "check help", "generate help", "deploy help", "dev help", "release help", "release changelog help", "release announcement help"]);
function help(args) {
  const prefix = (helpCommands.has(args.join(" ")) ? args.slice(0, -1) : args).filter(arg => !helpFlags.has(arg));
  let entries = registry.filter(task => prefix.every((arg, index) => task.command[index] === arg) && (["interactive", "advanced"].includes(task.visibility) || prefix.length >= task.command.length));
  if (!entries.length && prefix.length) {
    const task = findTask(prefix);
    if (!task) throw new Error("找不到此命令。");
    entries = [task];
  }
  console.log("pnpm menu · 项目控制台\n" + entries.map(task => "  " + cliText(task) + (task.usage ? " " + task.usage : "") + "  " + task.label).join("\n"));
}
async function main() {
  let args = process.argv.slice(2);
  if (args[0] === "dev" && args[1] === "site") args = [args[0], ...args.slice(2)];
  if (!args.length || args.some(arg => helpFlags.has(arg)) || helpCommands.has(args.join(" "))) { help(args); return; }
  const task = findTask(args);
  if (!task || task.id === "dev" && args[1] && !args[1].startsWith("-")) {
    if (registry.some(item => args.every((arg, index) => item.command[index] === arg))) { help(args); return; }
    throw new Error("无法识别命令：" + args.join(" ") + "。运行 pnpm menu 或 --help 查看操作。");
  }
  const taskArgs = args.slice(task.command.length);
  const steps = await taskPlan(task, taskArgs);
  if (task.id === "release:next" && !taskArgs.includes("--yes")) {
    console.log("发布计划：\n" + steps.map(phase => phase.label).join("\n") + "\n请从 pnpm menu 确认，或明确使用 --yes。");
    return;
  }
  if (!steps.length) return;
  if (task.risk === "write") console.log(task.environment.toUpperCase() + " · " + steps.map(phase => phase.command ? commandText(phase.command) : phase.label).join("\n"));
  const result = await executeTask(task, steps, { continueOnError: task.continueOnError });
  if (result.status === "cancelled") process.exitCode = 130;
  else if (result.status !== "passed") process.exitCode = result.results.find(phase => phase.exitCode)?.exitCode || 1;
}
main().catch(error => { console.error("操作未完成：" + error.message); process.exitCode = error.exitCode || 1; });
