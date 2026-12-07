import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { VERCEL_PREVIEW_MODE } from "../server/vercelPreview";
import { createVercelConfig } from "./vercel-config";

// Default production output remains static plus proxy. The opt-in preview bundles
// only the request handler, never the standalone process owner server/index.ts.
const config = createVercelConfig(process.env);
await rm(".vercel/output", { recursive: true, force: true });
await mkdir(".vercel/output", { recursive: true });
await cp("dist/public", ".vercel/output/static", { recursive: true });
await writeFile(".vercel/output/config.json", JSON.stringify(config, null, 2) + "\n");

if (process.env.VERCEL_API_MODE === VERCEL_PREVIEW_MODE) {
  const directory = ".vercel/output/functions/__byebi_api.func";
  await mkdir(directory, { recursive: true });
  const result = await build({
    entryPoints: ["server/vercelHandler.ts"], outfile: `${directory}/index.cjs`,
    bundle: true, platform: "node", target: "node24", format: "cjs",
    external: ["pg-native"], metafile: true,
  });
  // Keep runtime tooling and local environment files out of the function bundle.
  const forbidden = Object.keys(result.metafile!.inputs).filter(path =>
    /(?:server\/index\.ts|server\/vite\.ts|vite\.config|node_modules\/vite\/|\.env(?:\.|$))/.test(path),
  );
  if (forbidden.length) throw new Error("Unexpected development/startup code in Vercel API bundle");
  await writeFile(`${directory}/.vc-config.json`, JSON.stringify({
    runtime: "nodejs24.x", handler: "index.cjs", launcherType: "Nodejs",
    shouldAddHelpers: false, supportsResponseStreaming: true,
    maxDuration: 60, regions: ["dub1"],
  }, null, 2) + "\n");
}
