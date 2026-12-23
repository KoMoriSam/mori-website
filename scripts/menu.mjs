import { menu } from "./lib/menu-app.mjs";

menu().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
