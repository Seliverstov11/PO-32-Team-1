import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common'
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose'
import { PrismaService } from '../prisma/prisma.service'
import type { AuthUser, RoleName } from './roles'

const SEEN_THROTTLE_MS = 60_000

@Injectable()
export class AuthService {
  private readonly issuer = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '') + '/auth/v1'
  private readonly secret = process.env.SUPABASE_JWT_SECRET
    ? new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET)
    : null
  private jwks: JWTVerifyGetKey | null = null
  private readonly seen = new Map<string, number>()
  readonly devMode = process.env.AUTH_DISABLED === 'true' && process.env.NODE_ENV !== 'production'

  constructor(private readonly prisma: PrismaService) {}

  async authenticate(token: string | undefined): Promise<AuthUser> {
    if (!token) {
      if (this.devMode) return { id: null, fullName: 'Разработчик', role: 'manager' }
      throw new UnauthorizedException('Нужна авторизация')
    }
    let sub: string | undefined
    try {
      const options = { issuer: this.issuer, audience: 'authenticated' }
      const { payload } = this.secret
        ? await jwtVerify(token, this.secret, options)
        : await jwtVerify(token, this.keys(), options)
      sub = payload.sub
    } catch {
      throw new UnauthorizedException('Недействительный токен')
    }
    if (!sub) throw new UnauthorizedException('Недействительный токен')
    return this.loadProfile(sub)
  }

  private keys(): JWTVerifyGetKey {
    this.jwks ??= createRemoteJWKSet(new URL(this.issuer + '/.well-known/jwks.json'))
    return this.jwks
  }

  private async loadProfile(id: string): Promise<AuthUser> {
    const profile = await this.prisma.profile.findUnique({ where: { id }, include: { role: true } })
    if (!profile) throw new ForbiddenException('Профиль сотрудника не найден')
    if (!profile.isActive) throw new ForbiddenException('Учётная запись отключена')
    this.touch(profile.id)
    return { id: profile.id, fullName: profile.fullName, role: profile.role.name as RoleName }
  }

  private touch(id: string): void {
    const now = Date.now()
    if (now - (this.seen.get(id) ?? 0) < SEEN_THROTTLE_MS) return
    this.seen.set(id, now)
    this.prisma.$executeRaw`UPDATE "profiles" SET "last_seen_at" = now() WHERE "id" = ${id}::uuid`.catch(() =>
      this.seen.delete(id),
    )
  }
}
