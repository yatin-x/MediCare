'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

type Doctor = { id: string; name: string; email?: string | null; speciality: string | null }
type Slot = { start: string; label: string }

function todayYmd() {
  const now = new Date(Date.now() + 330 * 60 * 1000)
  return now.toISOString().slice(0, 10)
}

export default function BookPage() {
  const router = useRouter()
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [doctorId, setDoctorId] = useState('')
  const [date, setDate] = useState(todayYmd)
  const [slots, setSlots] = useState<Slot[]>([])
  const [closed, setClosed] = useState(false)
  const [scheduledAt, setScheduledAt] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadingSlots, setLoadingSlots] = useState(false)

  useEffect(() => {
    fetch('/api/doctors').then(r => r.json()).then(d => {
      const list = d.doctors ?? []
      setDoctors(list)
      if (list[0]) setDoctorId(list[0].id)
    })
  }, [])

  useEffect(() => {
    if (!doctorId || !date) return
    setLoadingSlots(true)
    setScheduledAt('')
    fetch(`/api/doctors/${doctorId}/slots?date=${encodeURIComponent(date)}`)
      .then(r => r.json())
      .then(d => {
        setSlots(d.slots ?? [])
        setClosed(Boolean(d.closed))
        setError(d.error || '')
      })
      .finally(() => setLoadingSlots(false))
  }, [doctorId, date])

  async function book(e: React.FormEvent) {
    e.preventDefault()
    if (!scheduledAt) {
      setError('Pick an open slot on this doctor’s timetable.')
      return
    }
    setBusy(true)
    setError('')
    const res = await fetch('/api/appointments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ doctorId, scheduledAt, reason }),
    })
    const data = await res.json()
    setBusy(false)
    if (!res.ok) {
      setError(data.error || 'Could not book')
      return
    }
    router.push('/patient')
  }

  return (
    <main>
      <h1 style={{ fontSize: '1.75rem', marginBottom: 8 }}>Request a slot</h1>
      <p style={{ color: 'var(--pat-muted)', marginBottom: 20 }}>
        Choose a doctor, then a time that is already on their clinic hours. The doctor starts the video call at that time; you join from Home.
      </p>

      {doctors.length === 0 ? (
        <div className="pat-card" style={{ padding: 24 }}>
          <p style={{ color: 'var(--pat-muted)' }}>No doctors are listed yet. Ask your clinic to create a doctor account, then come back here.</p>
          <Link href="/patient" className="pat-ghost" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none', marginTop: 16 }}>
            Back home
          </Link>
        </div>
      ) : (
        <form onSubmit={book} className="pat-card" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label htmlFor="doctor" className="pat-label">Doctor</label>
            <select id="doctor" className="pat-select" value={doctorId} onChange={e => setDoctorId(e.target.value)}>
              {doctors.map(d => (
                <option key={d.id} value={d.id}>
                  {d.name}{d.email ? ` · ${d.email}` : ''}{d.speciality ? ` · ${d.speciality}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="day" className="pat-label">Date</label>
            <input id="day" className="pat-input" type="date" required min={todayYmd()} value={date} onChange={e => setDate(e.target.value)} />
          </div>
          <div>
            <p className="pat-label" id="slot-label">Open slots (20 minutes, clinic time)</p>
            {loadingSlots ? (
              <p style={{ color: 'var(--pat-muted)' }}>Loading this day’s timetable…</p>
            ) : closed ? (
              <p style={{ color: 'var(--pat-muted)' }}>This doctor does not hold clinic on that day. Try another date.</p>
            ) : slots.length === 0 ? (
              <p style={{ color: 'var(--pat-muted)' }}>No remaining slots that day (past or already booked). Try another date.</p>
            ) : (
              <div role="listbox" aria-labelledby="slot-label" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {slots.map(s => (
                  <button
                    key={s.start}
                    type="button"
                    className={scheduledAt === s.start ? 'pat-cta' : 'pat-ghost'}
                    onClick={() => setScheduledAt(s.start)}
                    aria-pressed={scheduledAt === s.start}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div>
            <label htmlFor="reason" className="pat-label">Reason (optional)</label>
            <input id="reason" className="pat-input" value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. follow-up cough" />
          </div>
          {error && <p role="alert" style={{ color: 'var(--pat-warn)', fontSize: 14 }}>{error}</p>}
          <button type="submit" disabled={busy || !doctorId || !scheduledAt} className="pat-cta">
            {busy ? 'Booking…' : 'Confirm this slot'}
          </button>
        </form>
      )}
    </main>
  )
}
