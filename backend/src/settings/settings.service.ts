import { Injectable } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'

export const SETTING_DEFAULTS = {
  low_stock_threshold: 5,
  restock_default: 10,
} as const

export type SettingKey = keyof typeof SETTING_DEFAULTS

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async number(key: SettingKey): Promise<number> {
    const row = await this.prisma.setting.findUnique({ where: { key } })
    const value = Number(row?.value)
    return Number.isInteger(value) && value > 0 ? value : SETTING_DEFAULTS[key]
  }
}
