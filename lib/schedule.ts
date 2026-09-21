import { prisma } from '@/lib/prisma'

/** Asia/Kolkata — clinic times shown and stored relative to IST. */
export const CLINIC_TZ_OFFSET_MIN = 330
export const SLOT_MINS = 20

export const WEEKDAYS = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
] as const

export type ScheduleWindow = {
  weekday: number
  startMin: number
  endMin: number
  slotMins: number
}

/** Typical clinic: Mon–Sat morning + evening. */
export const DEFAULT_WINDOWS: ScheduleWindow[] = [1, 2, 3, 4, 5, 6].flatMap(weekday => [
  { weekday, startMin: 10 * 60, endMin: 13 * 60, slotMins: SLOT_MINS },
  { weekday, startMin: 16 * 60, endMin: 19 * 60, slotMins: SLOT_MINS },
])

export function minsToLabel(mins: number) {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  const ampm = h >= 12 ? 'pm' : 'am'
  const hr = h % 12 === 0 ? 12 : h % 12
  return `${hr}:${m.toString().padStart(2, '0')} ${ampm}`
}

export function clinicDateTime(dateYmd: string, minutesFromMidnight: number) {
  const [y, mo, d] = dateYmd.split('-').map(Number)
  return new Date(Date.UTC(y, mo - 1, d, 0, minutesFromMidnight - CLINIC_TZ_OFFSET_MIN))
}

export function weekdayInClinicTz(dateYmd: string) {
  return clinicDateTime(dateYmd, 12 * 60).getUTCDay()
}

export function todayYmd() {
  const now = new Date(Date.now() + CLINIC_TZ_OFFSET_MIN * 60 * 1000)
  return now.toISOString().slice(0, 10)
}

export async function ensureDoctorSchedule(doctorId: string) {
  const count = await prisma.doctorSchedule.count({ where: { doctorId } })
  if (count > 0) {
    return prisma.doctorSchedule.findMany({
      where: { doctorId },
      orderBy: [{ weekday: 'asc' }, { startMin: 'asc' }],
    })
  }
  await prisma.doctorSchedule.createMany({
    data: DEFAULT_WINDOWS.map(w => ({ ...w, doctorId })),
  })
  return prisma.doctorSchedule.findMany({
    where: { doctorId },
    orderBy: [{ weekday: 'asc' }, { startMin: 'asc' }],
  })
}

export async function listOpenSlots(doctorId: string, dateYmd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) {
    throw new Error('date must be YYYY-MM-DD')
  }
  const windows = await ensureDoctorSchedule(doctorId)
  const weekday = weekdayInClinicTz(dateYmd)
  const dayWindows = windows.filter(w => w.weekday === weekday)
  const dayStart = clinicDateTime(dateYmd, 0)
  const dayEnd = clinicDateTime(dateYmd, 24 * 60)

  const booked = await prisma.appointment.findMany({
    where: {
      doctorId,
      status: { notIn: ['cancelled'] },
      scheduledAt: { gte: dayStart, lt: dayEnd },
    },
    select: { scheduledAt: true, durationMins: true },
  })

  const taken = new Set(booked.map(b => b.scheduledAt.getTime()))
  const now = Date.now()
  const slots: { start: string; label: string }[] = []

  for (const w of dayWindows) {
    const step = w.slotMins || SLOT_MINS
    for (let t = w.startMin; t + step <= w.endMin; t += step) {
      const start = clinicDateTime(dateYmd, t)
      if (start.getTime() <= now) continue
      if (taken.has(start.getTime())) continue
      slots.push({
        start: start.toISOString(),
        label: minsToLabel(t),
      })
    }
  }
  return { weekday, windows: dayWindows, slots }
}

export async function slotIsOpen(doctorId: string, scheduledAt: Date) {
  const ist = new Date(scheduledAt.getTime() + CLINIC_TZ_OFFSET_MIN * 60 * 1000)
  const dateYmd = ist.toISOString().slice(0, 10)
  const { slots } = await listOpenSlots(doctorId, dateYmd)
  return slots.some(s => new Date(s.start).getTime() === scheduledAt.getTime())
}
