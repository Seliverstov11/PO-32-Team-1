import { HttpException, Logger } from '@nestjs/common'
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets'
import type { Server, Socket } from 'socket.io'
import { AuthService } from '../auth/auth.service'
import { corsOrigins } from '../common/cors'

@WebSocketGateway({ cors: { origin: corsOrigins() } })
export class RealtimeGateway implements OnGatewayConnection {
  private readonly logger = new Logger(RealtimeGateway.name)

  @WebSocketServer()
  server: Server

  constructor(private readonly auth: AuthService) {}

  async handleConnection(client: Socket) {
    try {
      const token = (client.handshake.auth as { token?: string } | undefined)?.token
      const user = await this.auth.authenticate(token)
      client.data.user = user
    } catch (e) {
      const status = e instanceof HttpException ? e.getStatus() : 500
      const message = e instanceof Error ? e.message : 'Ошибка авторизации'
      this.logger.warn(`Сокет ${client.id} отклонён: ${message}`)
      client.emit('auth:error', { status, message })
      client.disconnect(true)
    }
  }

  emit(event: string, payload: unknown) {
    if (!this.server) return
    this.server.emit(event, payload)
    this.logger.debug(event)
  }
}
