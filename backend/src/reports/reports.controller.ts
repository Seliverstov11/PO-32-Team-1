import { Controller, Get } from '@nestjs/common'
import { REPORTS_VIEW, Roles } from '../auth/roles'
import { ReportsService } from './reports.service'

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get('manager')
  @Roles(...REPORTS_VIEW)
  manager() {
    return this.reports.manager()
  }

  @Get('mobile')
  @Roles(...REPORTS_VIEW)
  mobile() {
    return this.reports.mobile()
  }
}
