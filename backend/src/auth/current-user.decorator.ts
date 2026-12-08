import { createParamDecorator, ExecutionContext } from '@nestjs/common'
import type { AuthRequest } from './auth.guard'
import type { AuthUser } from './roles'

export const CurrentUser = createParamDecorator(
  (_: unknown, context: ExecutionContext): AuthUser => context.switchToHttp().getRequest<AuthRequest>().user!,
)
