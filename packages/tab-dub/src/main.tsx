import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { I18nProvider } from './i18n'
import { useProject } from './stores/project'
import { synthesizeSample, SAMPLE_TEXT } from './engines/tts'
import { decodeToPcm16k, transcribe } from './engines/whisper'
import './index.css'

// expose for E2E tests / debugging (read-mostly)
;(window as any).__tabdub = useProject
// engines bridge for smoke tests: synthesize a sample, then Whisper round-trip it
;(window as any).__tabdubEngines = { synthesizeSample, SAMPLE_TEXT, decodeToPcm16k, transcribe }

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </React.StrictMode>,
)
