import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

test('environment bootstrap resolves project .env outside the working directory and preserves inherited keys', () => {
  const environmentModule = new URL('./environment.js', import.meta.url).href
  const geminiModule = new URL('./gemini.js', import.meta.url).href
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict'
    import { geminiEnvironmentDiagnostics } from ${JSON.stringify(environmentModule)}
    import { geminiConfiguration } from ${JSON.stringify(geminiModule)}
    assert.equal(geminiConfiguration().key, 'AQ-synthetic-inherited-key')
    console.log(JSON.stringify(geminiEnvironmentDiagnostics()))
  `], {
    cwd: tmpdir(),
    encoding: 'utf8',
    env: { ...process.env, GEMINI_API_KEY: ' AQ-synthetic-inherited-key ',
      GOOGLE_API_KEY: 'different-synthetic-key', GEMINI_MODEL: 'gemini-2.5-flash' },
  })
  assert.equal(child.status, 0, 'Isolated environment bootstrap failed')
  const diagnostics = JSON.parse(child.stdout.trim())
  assert.equal(diagnostics.envFile, fileURLToPath(new URL('../.env', import.meta.url)))
  assert.equal(realpathSync(diagnostics.cwd), realpathSync(tmpdir()))
  assert.equal(diagnostics.keyConfigured, true)
  assert.equal(diagnostics.keySource, 'process-environment')
  assert.equal(diagnostics.googleApiKeyPresent, true)
  assert.equal(diagnostics.googleApiKeyDiffers, true)
  assert.equal(diagnostics.googleApiKeyUsed, false)
  assert.doesNotMatch(child.stdout + child.stderr, /AQ-synthetic-inherited-key|different-synthetic-key/)
})
