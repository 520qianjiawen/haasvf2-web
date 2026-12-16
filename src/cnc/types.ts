export type Mode = 'MEM' | 'EDIT' | 'MDI' | 'JOG' | 'ZERO' | 'LIST'
export type Display =
  'program' | 'position' | 'offset' | 'current' | 'alarms' | 'diagnostic' | 'setting' | 'graphics' | 'list'
export type Status = 'ready' | 'run' | 'hold' | 'complete' | 'alarm' | 'off' | 'estop' | 'unhomed'
export type Handle = 'axis' | 'feed' | 'spindle' | 'scroll'
export type View = 'machine' | 'inside' | 'tool' | 'top'
export type Dialog =
  | 'keypad'
  | 'help'
  | 'programs'
  | 'editor'
  | 'setup'
  | 'restore'
  | 'screen'
  | 'settings'
  | 'erase'
  | 'release'
  | null
