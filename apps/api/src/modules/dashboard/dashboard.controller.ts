import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DashboardService } from './dashboard.service';
import { DashboardAnalisisService } from './dashboard-analisis.service';

@UseGuards(JwtAuthGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly service: DashboardService,
    private readonly analisis: DashboardAnalisisService,
  ) {}

  /** Resumen de la jornada por proceso. `fecha` (YYYY-MM-DD) opcional; por defecto hoy (calendario de Bogotá). */
  @Get('resumen')
  resumen(@CurrentUser() user: AuthContext, @Query('fecha') fecha?: string) {
    return this.service.resumen(user, fecha);
  }

  /** Dashboard 2.0: bloques independientes (cada uno carga por su lado). `cliente` = id opcional. */
  @Get('ejecutivo')
  ejecutivo(@CurrentUser() user: AuthContext, @Query('fecha') fecha?: string, @Query('cliente') cliente?: string) {
    return this.analisis.ejecutivo(user, fecha, cliente);
  }

  @Get('perdidas')
  perdidas(@CurrentUser() user: AuthContext, @Query('fecha') fecha?: string, @Query('cliente') cliente?: string) {
    return this.analisis.perdidas(user, fecha, cliente);
  }

  @Get('tendencias')
  tendencias(@CurrentUser() user: AuthContext, @Query('fecha') fecha?: string, @Query('cliente') cliente?: string) {
    return this.analisis.tendencias(user, fecha, cliente);
  }

  @Get('previsto')
  previsto(@CurrentUser() user: AuthContext, @Query('fecha') fecha?: string) {
    return this.analisis.previsto(user, fecha);
  }

  @Get('control')
  control(@CurrentUser() user: AuthContext, @Query('fecha') fecha?: string) {
    return this.analisis.control(user, fecha);
  }

  @Get('alertas-historia')
  historiaAlertas(@CurrentUser() user: AuthContext, @Query('fecha') fecha?: string) {
    return this.analisis.historiaAlertas(user, fecha);
  }
}
