import { test } from 'node:test'
import assert from 'node:assert/strict'
import { detectAllergyConflicts } from './safety.ts'
import { predictUrgencyRules } from './rules.ts'
import { groundClaims, isUnusableTranscriptChunk } from './grounding.ts'
import { decideWorkers } from './policy.ts'
import { extractInformation } from '../nlp.ts'
import { evaluateGoldens } from './eval.ts'
import { GOLDEN_CASES } from './golden.ts'

test('BLANK_AUDIO is unusable', () => {
  assert.equal(isUnusableTranscriptChunk('[BLANK_AUDIO]'), true)
})

test('rules urgency has no random fuzz', () => {
  const a = predictUrgencyRules('chest pain and shortness of breath')
  const b = predictUrgencyRules('chest pain and shortness of breath')
  assert.equal(a.urgency, 'high')
  assert.equal(a.confidence, b.confidence)
})

test('penicillin vs amoxicillin conflict', () => {
  const c = detectAllergyConflicts(['penicillin'], ['amoxicillin'])
  assert.ok(c.length > 0)
})

test('claims require transcript span', () => {
  const extracted = extractInformation('patient has fever and cough for 3 days')
  const claims = groundClaims('patient has fever and cough for 3 days', extracted)
  assert.ok(claims.length >= 2)
  const missing = groundClaims('hello world', extracted)
  assert.equal(missing.length, 0)
})

test('supervisor skips workers on empty transcript', () => {
  const plan = decideWorkers('', { symptoms: [], medicines: [], advice: [], duration: null }, [])
  assert.equal(plan.emptyTranscript, true)
  assert.equal(plan.workers.length, 0)
})

test('visit numbering is prior count plus one', async () => {
  const { visitNumberFromPriorCount, formatPriorLine } = await import('./patientContext.ts')
  assert.equal(visitNumberFromPriorCount(0), 1)
  assert.equal(visitNumberFromPriorCount(2), 3)
  const line = formatPriorLine({
    id: 'v1',
    createdAt: new Date('2026-01-15T00:00:00.000Z'),
    summary: null,
    soapDraft: null,
    symptoms: ['fever'],
    medicines: ['paracetamol'],
    urgency: 'low',
    noteStatus: 'draft',
    status: 'ended',
  }, 1)
  assert.match(line, /Visit 1/)
  assert.match(line, /fever/)
})

test('patient summary is not a diagnosis', async () => {
  const { buildPatientSummary } = await import('./policy.ts')
  const text = buildPatientSummary(
    { symptoms: ['cough'], medicines: ['paracetamol'], advice: ['rest'], duration: '3 days' },
    'low',
    2,
  )
  assert.match(text, /visit #2/)
  assert.match(text, /not a diagnosis/)
  assert.match(text, /not a prescription/)
})

test('golden suite mostly passes', () => {
  const report = evaluateGoldens(GOLDEN_CASES)
  assert.equal(report.fail, 0, JSON.stringify(report.results.map(r => ({ id: r.id, pass: r.pass, workers: r.plan.workers }))))
})

test('prior confirmed NKDA plus later allergy is a contradiction, not an overwrite', async () => {
  const { planMemory } = await import('./memory.ts')
  const transcript = 'patient is allergic to penicillin and has a rash'
  const extracted = extractInformation(transcript)
  const claims = groundClaims(transcript, extracted)
  const planned = planMemory({
    transcript,
    extracted,
    claims,
    prior: [{ id: 'a1', kind: 'allergy', text: 'no known drug allergy', status: 'clinician_confirmed' }],
    merged: { urgency: 'low', confidence: 0.5, conflict: false },
  })
  const allergy = planned.assertions.find(a => a.kind === 'allergy')
  assert.ok(allergy)
  assert.equal(allergy.status, 'uncertain')
  assert.equal(allergy.supersedesId, undefined)
  assert.ok(planned.events.some(e => e.type === 'contradiction'))
})

test('later duration for the same symptom supersedes instead of contradicting', async () => {
  const { planMemory } = await import('./memory.ts')
  const transcript = 'cough for 1 month'
  const extracted = extractInformation(transcript)
  const claims = groundClaims(transcript, extracted)
  const planned = planMemory({
    transcript,
    extracted,
    claims,
    prior: [{ id: 's1', kind: 'symptom', text: 'cough (2 weeks)', status: 'clinician_confirmed' }],
    merged: { urgency: 'low', confidence: 0.5, conflict: false },
  })
  const cough = planned.assertions.find(a => a.kind === 'symptom' && a.text.toLowerCase().includes('cough'))
  assert.ok(cough)
  assert.equal(cough.supersedesId, 's1')
  assert.equal(planned.events.some(e => e.type === 'contradiction'), false)
})

test('ungrounded drug is an event and is not stored as a fact', async () => {
  const { planMemory } = await import('./memory.ts')
  const transcript = 'patient has fever for 3 days'
  const extracted = { ...extractInformation(transcript), medicines: ['amoxicillin'] }
  const claims = groundClaims(transcript, extracted)
  const planned = planMemory({
    transcript,
    extracted,
    claims,
    prior: [],
    merged: { urgency: 'low', confidence: 0.5, conflict: false },
  })
  assert.equal(planned.assertions.some(a => a.kind === 'medicine'), false)
  assert.ok(planned.events.some(e => e.type === 'ungrounded' && /amoxicillin/i.test(e.summary)))
})

test('confirmed allergy assertions feed next-visit safety along with the chart', async () => {
  const { allergiesForSafety, liveConfirmed } = await import('./memory.ts')
  const live = liveConfirmed([
    { id: 'a1', kind: 'allergy', text: 'penicillin', status: 'clinician_confirmed' },
    { id: 'a2', kind: 'allergy', text: 'no known drug allergy', status: 'clinician_confirmed' },
    { id: 's1', kind: 'symptom', text: 'cough (2 weeks)', status: 'clinician_confirmed' },
    { id: 's2', kind: 'symptom', text: 'cough (1 month)', status: 'extracted', supersedesId: 's1' },
  ])
  assert.equal(live.some(a => a.id === 's1'), false)
  assert.ok(live.some(a => a.id === 'a1'))
  const allergens = allergiesForSafety(['ibuprofen'], [
    { id: 'a1', kind: 'allergy', text: 'penicillin', status: 'clinician_confirmed' },
    { id: 'nkda', kind: 'allergy', text: 'no known drug allergy', status: 'clinician_confirmed' },
  ])
  assert.deepEqual(allergens.sort(), ['ibuprofen', 'penicillin'].sort())
  const conflicts = detectAllergyConflicts(allergens, ['amoxicillin'])
  assert.ok(conflicts.length > 0)
})

test('ML and rules disagreement marks urgency uncertain', async () => {
  const { planMemory } = await import('./memory.ts')
  const { mergeUrgency } = await import('./rules.ts')
  const ml = { urgency: 'low' as const, confidence: 0.7, source: 'ml' as const }
  const rules = { urgency: 'high' as const, confidence: 0.74, source: 'rule-based' as const }
  const merged = mergeUrgency(ml, rules)
  assert.equal(merged.conflict, true)
  assert.equal(merged.urgency, 'high')
  const planned = planMemory({
    transcript: 'chest pain',
    extracted: { symptoms: ['chest pain'], medicines: [], advice: [], duration: null },
    claims: groundClaims('chest pain', { symptoms: ['chest pain'], medicines: [], advice: [], duration: null }),
    prior: [],
    merged,
    ml,
    rules,
  })
  const urgency = planned.assertions.find(a => a.kind === 'urgency')
  assert.equal(urgency?.status, 'uncertain')
  assert.equal(urgency?.text, 'high')
  assert.ok(planned.events.some(e => e.type === 'estimator_disagreement'))
})

test('SOAP note sign-off confirms extracted facts and leaves uncertain for review', async () => {
  const { applyNoteDecision } = await import('./memory.ts')
  assert.equal(applyNoteDecision('extracted', 'approved'), 'clinician_confirmed')
  assert.equal(applyNoteDecision('extracted', 'rejected'), 'rejected')
  assert.equal(applyNoteDecision('uncertain', 'approved'), null)
  assert.equal(applyNoteDecision('clinician_confirmed', 'rejected'), null)
})
