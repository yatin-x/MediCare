import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { listOpenSlots } from '@/lib/schedule'

export async function GET(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params
  const url = new URL(req.url)
  const date = url.searchParams.get('date') || ''

  const doctor = await prisma.user.findFirst({
    where: { id, role: 'doctor', isActive: true },
    select: { id: true, name: true },
  })
  if (!doctor) {
    return NextResponse.json({ error: 'Doctor not found' }, { status: 404 })
  }

  try {
    const { slots, weekday, windows } = await listOpenSlots(id, date)
    return NextResponse.json({
      doctor,
      date,
      weekday,
      closed: windows.length === 0,
      slots,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not list slots'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
