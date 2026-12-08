import { Logger } from '@nestjs/common'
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
      await this.auth.authenticate(token)
    } catch {
      client.disconnect(true)
    }
  }

  emit(event: string, payload: unknown) {
    if (!this.server) return
    this.server.emit(event, payload)
    this.logger.debug(event)
  }
}
