import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import type { AuthUser, RoleName } from '../auth/roles'
import type { Prisma } from '../generated/prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { RealtimeGateway } from '../realtime/realtime.gateway'
import type { UpdateStaffDto } from './dto'

const ONLINE_WINDOW_MS = 5 * 60_000

export interface StaffView {
  id: string
  fullName: string
  role: RoleName
  roleDescription: string | null
  isActive: boolean
  lastSeenAt: string | null
  online: boolean
  createdAt: string
}

const INCLUDE = { role: true } satisfies Prisma.ProfileInclude
type Row = Prisma.ProfileGetPayload<{ include: typeof INCLUDE }>

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
  ) {}

  private toView(p: Row): StaffView {
    return {
      id: p.id,
      fullName: p.fullName,
      role: p.role.name as RoleName,
      roleDescription: p.role.description,
      isActive: p.isActive,
      lastSeenAt: p.lastSeenAt?.toISOString() ?? null,
      online: p.isActive && !!p.lastSeenAt && Date.now() - p.lastSeenAt.getTime() < ONLINE_WINDOW_MS,
      createdAt: p.createdAt.toISOString(),
    }
  }

  async list(): Promise<StaffView[]> {
    const rows = await this.prisma.profile.findMany({
      include: INCLUDE,
      orderBy: [{ isActive: 'desc' }, { fullName: 'asc' }],
    })
    return rows.map((p) => this.toView(p))
  }

  async detail(id: string): Promise<StaffView> {
    const p = await this.prisma.profile.findUnique({ where: { id }, include: INCLUDE })
    if (!p) throw new NotFoundException('Сотрудник не найден')
    return this.toView(p)
  }

  async update(id: string, dto: UpdateStaffDto, user: AuthUser): Promise<StaffView> {
    if (dto.role === undefined && dto.isActive === undefined) throw new BadRequestException('Нечего менять')
    const current = await this.detail(id)
    if (id === user.id && ((dto.role && dto.role !== 'manager') || dto.isActive === false)) {
      throw new ConflictException('Нельзя снять права или отключить собственную учётную запись')
    }
    const demotes = current.role === 'manager' && ((dto.role && dto.role !== 'manager') || dto.isActive === false)
    if (demotes && current.isActive) {
      const managers = await this.prisma.profile.count({ where: { isActive: true, role: { name: 'manager' } } })
      if (managers <= 1) throw new ConflictException('Должна остаться хотя бы одна активная заведующая')
    }
    let roleId: string | undefined
    if (dto.role) {
      const role = await this.prisma.role.findUnique({ where: { name: dto.role } })
      if (!role) throw new BadRequestException(`Роль ${dto.role} не найдена в базе`)
      roleId = role.id
    }
    const p = await this.prisma.profile.update({
      where: { id },
      data: { ...(roleId ? { roleId } : {}), ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) },
      include: INCLUDE,
    })
    const view = this.toView(p)
    this.realtime.emit('staff:changed', { id: view.id })
    return view
  }
}
