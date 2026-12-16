import type { Pendant } from '../panel/pendant'

// Entirely synthesized locally and initialized only on a user gesture.
export function setupAudio(s: Pendant) {
  let audio: AudioContext | undefined
  let gain: GainNode, spin: OscillatorNode, teeth: OscillatorNode
  let last = ''
  const sync = () => {
    if (!audio) return
    const key = [s.sound, s.rpm, s.stock.cutting, document.hidden].join()
    if (last === key) return
    last = key
    const t = audio.currentTime
    gain.gain.setTargetAtTime(
      s.sound && s.rpm && !document.hidden ? (s.stock.cutting ? 0.027 : 0.013) : 0,
      t,
      0.05,
    )
    spin.frequency.setTargetAtTime(46 + (s.rpm / 60) * 2, t, 0.16)
    teeth.frequency.setTargetAtTime(90 + (s.rpm / 60) * (s.stock.cutting ? 7 : 4), t, 0.16)
  }
  const click = (e: Event) => {
    if (!s.sound || !window.AudioContext) return
    if (!audio) {
      audio = new AudioContext()
      gain = audio.createGain()
      gain.gain.value = 0
      gain.connect(audio.destination)
      spin = audio.createOscillator()
      teeth = audio.createOscillator()
      spin.type = 'triangle'
      for (const osc of [spin, teeth]) {
        osc.connect(gain)
        osc.start()
      }
    }
    if (audio.state === 'suspended') void audio.resume()
    sync()
    if (!(e.target instanceof Element && e.target.closest('.metal-face button'))) return
    const tick = audio.createOscillator(),
      env = audio.createGain(),
      t = audio.currentTime
    tick.type = 'triangle'
    tick.frequency.value = 1300
    tick.frequency.exponentialRampToValueAtTime(80, t + 0.037)
    env.gain.value = 0.115
    env.gain.exponentialRampToValueAtTime(0.0001, t + 0.042)
    tick.connect(env).connect(audio.destination)
    tick.start(t)
    tick.stop(t + 0.045)
  }
  const unsubscribe = s.subscribe(sync)
  window.addEventListener('click', click)
  document.addEventListener('visibilitychange', sync)
  return () => {
    window.removeEventListener('click', click)
    document.removeEventListener('visibilitychange', sync)
    unsubscribe()
    void audio?.close()
  }
}
