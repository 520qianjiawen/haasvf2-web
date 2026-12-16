import { useEffect, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import { samples } from './cnc/programs'
import { Pendant } from './panel/pendant'
import { Controls } from './panel/Controls'
import { Header } from './ui/Header'
import { Scene } from './ui/Scene'
import { Dialogs } from './ui/Dialogs'
import { setupInput } from './ui/input'
import { setupAudio } from './ui/audio'
import './responsive.css'

const s = new Pendant(samples)
function App() {
  useSyncExternalStore(s.subscribe, s.snapshot)
  useEffect(() => setupInput(s), [])
  useEffect(() => setupAudio(s), [])
  return (
    <div className={'app' + (s.hidePanel ? ' no-panel' : '')}>
      <Header s={s} />
      <main>
        <Scene s={s} />
        {!s.hidePanel && (
          <aside className="console-area">
            <Controls s={s} />
          </aside>
        )}
      </main>
      <Dialogs s={s} />
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
