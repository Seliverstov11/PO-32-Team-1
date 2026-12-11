import { Controller, Get } from '@nestjs/common'
import { CurrentUser } from './current-user.decorator'
import type { AuthUser } from './roles'

@Controller('auth')
export class AuthController {
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user
  }
}
