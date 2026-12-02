import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";

export function registerWorkerHooks() {
  registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== "cloudflare:workers") return next(specifier, context);
      return {
        url: "data:text/javascript,export class WorkerEntrypoint { constructor(ctx, env) { this.ctx = ctx; this.env = env } }; export class DurableObject extends WorkerEntrypoint {}",
        shortCircuit: true,
      };
    },
  });
}

export function database() {
  const sqlite = new DatabaseSync(":memory:");
  return {
    sqlite,
    prepare(sql) {
      const prepared = sqlite.prepare(sql);
      const bind = (...args) => ({
        first: async () => prepared.get(...args) ?? null,
        all: async () => ({ results: prepared.all(...args) }),
        run: async () => prepared.run(...args),
      });
      return { ...bind(), bind };
    },
    async batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = [];
        for (const statement of statements) results.push(await statement.all());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
