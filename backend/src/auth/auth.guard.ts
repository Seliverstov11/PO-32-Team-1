import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { AuthService } from './auth.service'
import { PUBLIC_KEY, ROLES_KEY, type AuthUser, type RoleName } from './roles'

export type AuthRequest = Request & { user?: AuthUser }

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()]
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets)) return true
    const req = context.switchToHttp().getRequest<AuthRequest>()
    const header = req.headers.authorization
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined
    req.user = await this.auth.authenticate(token)
    const roles = this.reflector.getAllAndOverride<RoleName[]>(ROLES_KEY, targets)
    if (roles?.length && !roles.includes(req.user.role)) throw new ForbiddenException('Недостаточно прав')
    return true
  }
}
