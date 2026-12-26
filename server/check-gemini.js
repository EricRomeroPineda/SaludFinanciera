import { generateGeminiContent, logGeminiConfiguration } from './gemini.js'

logGeminiConfiguration()
try {
  const text = await generateGeminiContent('Responde únicamente: OK', {
    maxOutputTokens: 1024, temperature: 0.3,
  })
  if (!text) {
    console.error('[GEMINI CHECK] GEMINI_API_KEY no está configurada en este proceso.')
    process.exitCode = 1
  } else console.info('[GEMINI CHECK] generateContent funciona con el modelo configurado. No se enviaron datos financieros.')
} catch (error) {
  console.error('[GEMINI CHECK]', error.message)
  process.exitCode = 1
}
