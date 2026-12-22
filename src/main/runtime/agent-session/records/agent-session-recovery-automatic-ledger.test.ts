import { describe, expect, it } from 'vitest'
import type { AgentSessionResumeMarker } from '../../../../shared/agent-session/lifecycle/resume/agent-session-resume-marker'
import type { AgentSessionRestartActivity } from '../../../../shared/agent-session/lifecycle/stopping/agent-session-restart-activity'
import {
  AUTOMATIC_CONTINUATION_WINDOW_MS,
  automaticallyContinuable
} from './agent-session-recovery-automatic-ledger'

const ledger = { taken: {}, passed: [], dismissed: [] }

function cut(activity: AgentSessionRestartActivity): AgentSessionResumeMarker {
  return {
    sessionId: 'chat',
    work: { kind: 'turn', id: 't1' },
    recordedAt: 1,
    trigger: 'quit',
    providerHandleRoot: 'root',
    teardownId: 'teardown',
    activity
  }
}

const question = { kind: 'question' as const, label: 'Which branch?' }
const waiting = cut({ state: 'blocked', prompts: [question], tasks: [] })

describe('automatic continuation after a restart', () => {
  it('continues a chat that was only waiting on its person, so its agent asks again', () => {
    const approval = { kind: 'approval' as const, label: 'Run the migration?' }
    const asking: AgentSessionRestartActivity[] = [
      { state: 'blocked', prompts: [question], tasks: [] },
      { state: 'blocked', prompts: [approval], tasks: [] },
      // A cut subagent may be the one asking: the lead is told to recover it and ask again.
      { state: 'blocked', prompts: [question], tasks: [{ kind: 'agent', label: 'review' }] },
      { state: 'blocked', prompts: [question], tasks: [{ kind: 'command', label: 'build' }] }
    ]
    for (const activity of asking) {
      expect(automaticallyContinuable(ledger, cut(activity), 10)).toBe(true)
    }
  })

  it('leaves a crash cut whose agent may still be running to its person', () => {
    const crash = { trigger: 'crash' as const, exitUnproven: true as const }
    expect(automaticallyContinuable(ledger, { ...waiting, ...crash }, 10)).toBe(false)
    const working = cut({ state: 'working', prompts: [], tasks: [] })
    expect(automaticallyContinuable(ledger, { ...working, ...crash }, 10)).toBe(false)
  })

  it('continues a cut once, never one a launch passed over, and at most three a chat in five minutes', () => {
    const now = 10 * AUTOMATIC_CONTINUATION_WINDOW_MS
    const takenAt = (at: number, work: string) => ({ at, work })
    const once = { ...ledger, taken: { chat: [takenAt(now - 1, 'turn:t1')] } }
    expect(automaticallyContinuable(once, waiting, now)).toBe(false)
    const passedOver = { ...ledger, passed: ['chat:teardown:1'] }
    expect(automaticallyContinuable(passedOver, waiting, now)).toBe(false)
    const recent = [
      takenAt(now - 3, 'turn:a'),
      takenAt(now - 2, 'turn:b'),
      takenAt(now - 1, 'turn:c')
    ]
    const crowded = { ...ledger, taken: { chat: recent } }
    expect(automaticallyContinuable(crowded, waiting, now)).toBe(false)
    const shifted = recent.map((entry) => ({
      ...entry,
      at: entry.at - AUTOMATIC_CONTINUATION_WINDOW_MS
    }))
    const settled = { ...ledger, taken: { chat: shifted } }
    expect(automaticallyContinuable(settled, waiting, now)).toBe(true)
  })
})
