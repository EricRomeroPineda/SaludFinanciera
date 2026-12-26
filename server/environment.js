import { fileURLToPath } from 'node:url'
import { config } from 'dotenv'

export const environmentFile = fileURLToPath(new URL('../.env', import.meta.url))
const inheritedGeminiKey = process.env.GEMINI_API_KEY
const loaded = config({ path: environmentFile, quiet: true, override: false })
if (loaded.error && loaded.error.code !== 'ENOENT') {
  throw new Error(`No se pudo cargar el archivo de entorno del proyecto (${loaded.error.code || 'ERROR'}).`)
}
const clean = (value) => typeof value === 'string' ? value.trim() : ''

export function geminiEnvironmentDiagnostics() {
  const key = clean(process.env.GEMINI_API_KEY)
  const fileKey = clean(loaded.parsed?.GEMINI_API_KEY)
  const googleKey = clean(process.env.GOOGLE_API_KEY)
  return {
    envFile: environmentFile,
    envFileLoaded: !loaded.error,
    cwd: process.cwd(),
    keyConfigured: Boolean(key),
    keySource: !key ? 'missing' : inheritedGeminiKey !== undefined ? 'process-environment'
      : fileKey && key === fileKey ? 'project-env-file' : 'process-environment',
    inheritedKeyOverridesFile: inheritedGeminiKey !== undefined && Boolean(fileKey)
      && clean(inheritedGeminiKey) !== fileKey,
    googleApiKeyPresent: Boolean(googleKey),
    googleApiKeyDiffers: Boolean(googleKey && key && googleKey !== key),
    googleApiKeyUsed: false,
    systemdInvocation: Boolean(process.env.INVOCATION_ID),
    node: process.version,
  }
}
