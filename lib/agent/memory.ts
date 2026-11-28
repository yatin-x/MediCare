import { findQuoteSpan } from './grounding.ts'
import { mergeUrgency } from './rules.ts'
import type { ClinicalClaim, ExtractedInfo, UrgencyResult } from './types.ts'

export type AssertionKind = 'symptom' | 'allergy' | 'medicine' | 'urgency'
export type AssertionStatus = 'extracted' | 'uncertain' | 'clinician_confirmed' | 'rejected'

export type PriorAssertion = {
  id: string
  kind: string
  text: string
  status: string
}

export type PlannedAssertion = {
  key: string
  kind: AssertionKind
  text: string
  status: AssertionStatus
  quote: string | null
  start: number | null
  end: number | null
  supersedesId?: string
}

export type PlannedEvent = {
  type: 'contradiction' | 'estimator_disagreement' | 'ungrounded'
  summary: string
  assertionKey?: string
}

const NONE_ALLERGY = 'no known drug allergy'

function normalize(s: string) {
  return s.toLowerCase().trim()
}

function isNoneAllergy(text: string) {
  return /no known (drug )?allerg/i.test(text) || text === NONE_ALLERGY
}

export type ChartAssertion = {
  id: string
  kind: string
  text: string
  status: string
  visitId?: string
  supersedesId?: string | null
}

/** Confirmed facts that have not been replaced by a later non-rejected assertion. */
export function liveConfirmed(assertions: ChartAssertion[]): ChartAssertion[] {
  const superseded = new Set(
    assertions
      .filter(a => a.supersedesId && a.status !== 'rejected')
      .map(a => a.supersedesId as string),
  )
  return assertions.filter(a => a.status === 'clinician_confirmed' && !superseded.has(a.id))
}

/** SOAP note sign-off only moves grounded `extracted` facts. Uncertain stays for Review required. */
export function applyNoteDecision(
  status: string,
  decision: 'approved' | 'rejected',
): 'clinician_confirmed' | 'rejected' | null {
  if (status !== 'extracted') return null
  return decision === 'approved' ? 'clinician_confirmed' : 'rejected'
}

/** Chart allergies plus live confirmed allergy mentions (NKDA is not an allergen). */
export function allergiesForSafety(chartAllergies: string[], assertions: ChartAssertion[]): string[] {
  const fromMemory = liveConfirmed(assertions)
    .filter(a => a.kind === 'allergy' && !isNoneAllergy(a.text))
    .map(a => a.text)
  const seen = new Set<string>()
  const out: string[] = []
  for (const t of [...chartAllergies, ...fromMemory]) {
    const n = normalize(t)
    if (!n || isNoneAllergy(t) || seen.has(n)) continue
    seen.add(n)
    out.push(t)
  }
  return out
}

function claimFor(claims: ClinicalClaim[], kind: ClinicalClaim['kind'], text: string) {
  const n = normalize(text)
  return claims.find(c => c.kind === kind && normalize(c.text) === n) ?? null
}

function symptomStem(text: string) {
  return normalize(text).replace(/\s*\(.*\)\s*$/, '').trim()
}

export function allergyFromTranscript(transcript: string): { text: string; none: boolean; quote: string; start: number; end: number } | null {
  const noneSpan = findQuoteSpan(transcript, 'no known drug allerg')
    ?? findQuoteSpan(transcript, 'no known allerg')
    ?? findQuoteSpan(transcript, 'no drug allerg')
    ?? findQuoteSpan(transcript, 'nkda')
  if (noneSpan) {
    return { text: NONE_ALLERGY, none: true, ...noneSpan }
  }
  const lower = transcript.toLowerCase()
  const patterns = [
    /allerg(?:y|ic) to ([a-z0-9]+)/i,
    /reaction to ([a-z0-9]+)/i,
    /([a-z0-9]+) allergy/i,
  ]
  for (const p of patterns) {
    const m = lower.match(p)
    if (!m?.[1]) continue
    const captured = m[1]
    const span = findQuoteSpan(transcript, m[0]) ?? findQuoteSpan(transcript, captured)
    if (!span) continue
    return { text: captured.toLowerCase(), none: false, ...span }
  }
  return null
}

export function planMemory(opts: {
  transcript: string
  extracted: ExtractedInfo
  claims: ClinicalClaim[]
  prior: PriorAssertion[]
  merged: ReturnType<typeof mergeUrgency>
  ml?: UrgencyResult
  rules?: UrgencyResult
}): { assertions: PlannedAssertion[]; events: PlannedEvent[] } {
  const assertions: PlannedAssertion[] = []
  const events: PlannedEvent[] = []
  const priorLive = opts.prior.filter(p => p.status !== 'rejected')
  const priorConfirmed = priorLive.filter(p => p.status === 'clinician_confirmed')

  for (const sx of opts.extracted.symptoms) {
    const claim = claimFor(opts.claims, 'symptom', sx)
    if (!claim) continue
    const durationClaim = opts.extracted.duration
      ? opts.claims.find(c => c.kind === 'duration')
      : undefined
    const text = durationClaim ? `${sx} (${opts.extracted.duration})` : sx
    const prev = priorConfirmed.find(p => p.kind === 'symptom' && symptomStem(p.text) === symptomStem(sx))
    const row: PlannedAssertion = {
      key: `symptom:${normalize(sx)}`,
      kind: 'symptom',
      text,
      status: 'extracted',
      quote: durationClaim?.quote ?? claim.quote,
      start: (durationClaim ?? claim).start,
      end: (durationClaim ?? claim).end,
    }
    if (prev && normalize(prev.text) !== normalize(text)) {
      row.supersedesId = prev.id
    }
    assertions.push(row)
  }

  for (const med of opts.extracted.medicines) {
    const claim = claimFor(opts.claims, 'medicine', med)
    if (!claim) {
      events.push({
        type: 'ungrounded',
        summary: `Medicine “${med}” was extracted but has no transcript span — not stored as a fact.`,
      })
      continue
    }
    assertions.push({
      key: `medicine:${normalize(med)}`,
      kind: 'medicine',
      text: med,
      status: 'extracted',
      quote: claim.quote,
      start: claim.start,
      end: claim.end,
    })
  }

  const allergy = allergyFromTranscript(opts.transcript)
  if (allergy) {
    const priorNone = priorConfirmed.find(p => p.kind === 'allergy' && isNoneAllergy(p.text))
    const priorPos = priorConfirmed.filter(p => p.kind === 'allergy' && !isNoneAllergy(p.text))
    const row: PlannedAssertion = {
      key: `allergy:${normalize(allergy.text)}`,
      kind: 'allergy',
      text: allergy.text,
      status: 'extracted',
      quote: allergy.quote,
      start: allergy.start,
      end: allergy.end,
    }
    if (!allergy.none && priorNone) {
      row.status = 'uncertain'
      events.push({
        type: 'contradiction',
        summary: `Prior confirmed “${priorNone.text}” conflicts with current “${allergy.text}”. Do not overwrite — doctor must resolve.`,
        assertionKey: row.key,
      })
    } else if (allergy.none && priorPos.length > 0) {
      row.status = 'uncertain'
      events.push({
        type: 'contradiction',
        summary: `Current “no known drug allergy” conflicts with prior confirmed ${priorPos.map(p => p.text).join(', ')}. Do not overwrite — doctor must resolve.`,
        assertionKey: row.key,
      })
    }
    assertions.push(row)
  }

  const urgencyRow: PlannedAssertion = {
    key: 'urgency',
    kind: 'urgency',
    text: opts.merged.urgency,
    status: opts.merged.conflict ? 'uncertain' : 'extracted',
    quote: null,
    start: null,
    end: null,
  }
  assertions.push(urgencyRow)
  if (opts.merged.conflict) {
    events.push({
      type: 'estimator_disagreement',
      summary: `Urgency estimators disagree (ML ${opts.ml?.urgency ?? 'n/a'} vs rules ${opts.rules?.urgency ?? 'n/a'}). Stored as uncertain — not confirmed.`,
      assertionKey: 'urgency',
    })
  }

  return { assertions, events }
}
