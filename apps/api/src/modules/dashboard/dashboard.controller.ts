import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DashboardService } from './dashboard.service';

@UseGuards(JwtAuthGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  /** Resumen de la jornada por proceso. `fecha` (YYYY-MM-DD) opcional; por defecto hoy (calendario de Bogotá). */
  @Get('resumen')
  resumen(@CurrentUser() user: AuthContext, @Query('fecha') fecha?: string) {
    return this.service.resumen(user, fecha);
  }
}
