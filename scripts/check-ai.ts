import { z } from "zod";
import { embed, generate, providers } from "../lib/ai/providers";

if (process.loadEnvFile) {
  for (const path of [".env.local", ".env"]) {
    try { process.loadEnvFile(path); } catch { /* CI can inject secrets directly. */ }
  }
}
const diagnostic = async () => {};
for (const provider of ["bedrock", "gemini"] as const) {
  if (!providers().includes(provider) || !providers(true).includes(provider)) {
    console.error(`${provider}: missing credentials`);
    process.exitCode = 1;
    continue;
  }
  try {
    await generate(z.object({ ready: z.literal(true) }), "Return ready=true.", {}, diagnostic, [provider]);
    const { model } = await embed("Education", diagnostic, [provider]);
    console.log(`${provider}: structured text and ${model} OK`);
  } catch { console.error(`${provider}: check region, models, quota and permissions`); process.exitCode = 1; }
}
