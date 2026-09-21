import { NextResponse } from 'next/server'
import { getAppUser, isDoctor } from '@/lib/session'
import { prisma } from '@/lib/prisma'
import { SLOT_MINS, WEEKDAYS, ensureDoctorSchedule } from '@/lib/schedule'

export async function GET() {
  const user = await getAppUser()
  if (!user || !isDoctor(user)) {
    return NextResponse.json({ error: 'Only doctors can edit clinic hours' }, { status: 401 })
  }
  const windows = await ensureDoctorSchedule(user.id)
  return NextResponse.json({
    timezone: 'Asia/Kolkata',
    weekdays: WEEKDAYS,
    windows,
  })
}

export async function PUT(req: Request) {
  const user = await getAppUser()
  if (!user || !isDoctor(user)) {
    return NextResponse.json({ error: 'Only doctors can edit clinic hours' }, { status: 401 })
  }

  const body = await req.json()
  const incoming = Array.isArray(body.windows) ? body.windows : []
  const windows: { weekday: number; startMin: number; endMin: number; slotMins: number }[] = []

  for (const raw of incoming) {
    const weekday = Number(raw.weekday)
    const startMin = Number(raw.startMin)
    const endMin = Number(raw.endMin)
    const slotMins = Number(raw.slotMins) || SLOT_MINS
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
      return NextResponse.json({ error: 'Invalid weekday' }, { status: 400 })
    }
    if (!Number.isFinite(startMin) || !Number.isFinite(endMin) || endMin <= startMin) {
      return NextResponse.json({ error: 'Each window needs a start before the end' }, { status: 400 })
    }
    windows.push({ weekday, startMin, endMin, slotMins })
  }

  await prisma.$transaction([
    prisma.doctorSchedule.deleteMany({ where: { doctorId: user.id } }),
    ...windows.map(w => prisma.doctorSchedule.create({ data: { ...w, doctorId: user.id } })),
  ])

  const saved = await prisma.doctorSchedule.findMany({
    where: { doctorId: user.id },
    orderBy: [{ weekday: 'asc' }, { startMin: 'asc' }],
  })
  return NextResponse.json({ windows: saved })
}
