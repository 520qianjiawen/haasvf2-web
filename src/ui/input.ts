import { importFile } from './Dialogs'
import type { Pendant } from '../panel/pendant'
import type { Axis } from '../cnc/machine'

const normal: Record<string, string> = {
  ArrowUp: 'UP',
  ArrowDown: 'DOWN',
  ArrowLeft: 'LEFT',
  ArrowRight: 'RIGHT',
  Home: 'HOME',
  End: 'END',
  PageUp: 'PAGE UP',
  PageDown: 'PAGE DOWN',
  Backspace: 'CANCEL',
  Enter: 'ENTER',
  Insert: 'INSERT',
  Delete: 'DELETE',
  F1: 'F1',
  F2: 'F2',
  F3: 'F3',
  F4: 'F4',
  '?': 'HELP',
}
const jogKeys: Record<string, [Axis, number]> = {
  ArrowLeft: ['x', -1],
  ArrowRight: ['x', 1],
  ArrowUp: ['y', 1],
  ArrowDown: ['y', -1],
  PageUp: ['z', 1],
  PageDown: ['z', -1],
}
export function setupInput(s: Pendant) {
  let axisKey = ''
  function down(e: KeyboardEvent) {
    if (e.isComposing || e.defaultPrevented) return
    if (e.key === 'Escape' && e.shiftKey) {
      e.preventDefault()
      s.dialog = s.returnDialog = null
      s.eStop()
      return
    }
    if (s.dialog && s.dialog !== 'screen' && s.dialog !== 'keypad') return
    const target = e.target
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    )
      return
    if (e.key === 'Escape') {
      if (s.dialog) return
      e.preventDefault()
      s.press('RESET')
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      if (!e.repeat) s.press('CYCLE START')
    } else if (!e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === ' ' && (s.running || s.jogDir || s.jogLock)) {
        e.preventDefault()
        s.hold()
        return
      }
      if (
        target instanceof HTMLButtonElement &&
        target.matches(':focus-visible') &&
        (e.key === ' ' || e.key === 'Enter') &&
        !s.input
      )
        return
      if (e.key === ' ') {
        e.preventDefault()
        if (s.mode === 'EDIT' || s.mode === 'MDI') s.press('SPACE')
      } else if (s.mode === 'JOG' && s.display === 'position' && jogKeys[e.key]) {
        e.preventDefault()
        if (!e.repeat && !axisKey) {
          axisKey = e.key
          s.selectAxis(...jogKeys[e.key])
        }
      } else if (normal[e.key]) {
        e.preventDefault()
        if (!e.repeat || ['UP', 'DOWN', 'LEFT', 'RIGHT', 'CANCEL'].includes(normal[e.key]))
          s.press(normal[e.key])
      } else if (/^[a-z0-9.,+*/()%;=#-]$/i.test(e.key)) {
        e.preventDefault()
        if (e.key === ';') s.confirm()
        else s.type(e.key.toUpperCase())
      }
    }
  }
  function up(e: KeyboardEvent) {
    if (e.key === axisKey) {
      axisKey = ''
      s.releaseAxis()
    }
  }
  function cancelJog() {
    axisKey = ''
    s.jogLock = false
    s.releaseAxis()
  }
  function visibility() {
    if (document.hidden) {
      cancelJog()
      s.hold('hidden')
    }
  }
  function over(e: DragEvent) {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
  }
  function drop(e: DragEvent) {
    const f = e.dataTransfer?.files[0]
    if (!f) return
    e.preventDefault()
    if (s.dialog === 'editor' || s.dialog === 'erase') return
    void importFile(s, f)
  }
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  window.addEventListener('blur', cancelJog)
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('dragover', over)
  window.addEventListener('drop', drop)
  return () => {
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
    window.removeEventListener('blur', cancelJog)
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('dragover', over)
    window.removeEventListener('drop', drop)
  }
}
