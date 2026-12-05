import { applyBackfillLocal, pushBackfillRemote } from "./backfill/apply";

async function main() {
  const args = process.argv.slice(2);
  const values: Record<string, string> = {};
  const flags = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (["--apply", "--publish-matched", "--with-credits"].includes(arg)) flags.add(arg);
    else if (["--mode", "--dir", "--db", "--base-url", "--token", "--cookie"].includes(arg) && args[i + 1]) values[arg] = args[++i];
    else throw new Error(`Unknown or incomplete argument: ${arg}`);
  }
  const mode = values["--mode"] ?? "local";
  const options = { dir: values["--dir"], dbPath: values["--db"], apply: flags.has("--apply"), publishMatched: flags.has("--publish-matched"), withCredits: flags.has("--with-credits") };
  if (mode === "local") console.log(JSON.stringify(await applyBackfillLocal(options), null, 2));
  else if (mode === "remote") console.log(JSON.stringify(await pushBackfillRemote({ ...options, baseUrl: values["--base-url"], token: values["--token"] ?? process.env.LIVE_INGEST_TOKEN ?? "", cookie: values["--cookie"] }), null, 2));
  else throw new Error("--mode must be local or remote");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
