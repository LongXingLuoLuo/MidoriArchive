import { resolveWorks } from "./backfill/resolve-works";

const args = process.argv.slice(2);
const i = args.indexOf("--dir");
if (i >= 0 && (!args[i + 1] || args[i + 1]!.startsWith("--"))) throw new Error("Missing --dir value");
resolveWorks(i < 0 ? "data/backfill" : args[i + 1]!, args.includes("--refresh"))
  .then(results => console.log(`Resolved ${results.filter(r => r.match).length}/${results.length} works`))
  .catch(error => { console.error(error); process.exitCode = 1; });
