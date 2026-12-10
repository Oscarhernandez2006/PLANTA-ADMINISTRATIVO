import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { InformesService } from './informes.service';
import { TrazabilidadService } from './trazabilidad.service';
import { InformeAcondicionamientoService } from './informe-acondicionamiento.service';

@UseGuards(JwtAuthGuard)
@Controller('informes')
export class InformesController {
  constructor(
    private readonly service: InformesService,
    private readonly trazabilidad: TrazabilidadService,
    private readonly acond: InformeAcondicionamientoService,
  ) {}

  /** 02.0 Informe sacrificio: órdenes de beneficio entre `desde` y `hasta` (YYYY-MM-DD), opcionalmente de un cliente. */
  @Get('sacrificio')
  sacrificio(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.sacrificio(user, desde, hasta, cliente);
  }

  /** Detalle por animal de una orden de beneficio. */
  @Get('sacrificio/:ob')
  sacrificioDetalle(@CurrentUser() user: AuthContext, @Param('ob') ob: string) {
    return this.service.sacrificioDetalle(user, ob);
  }

  /** 02.0 Informe consolidado histórico: lotes del histórico de beneficio entre `desde` y `hasta`, opcionalmente de un firmador. */
  @Get('consolidado-historico')
  consolidadoHistorico(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('firmador') firmador?: string) {
    return this.service.consolidadoHistorico(user, desde, hasta, firmador);
  }

  /** Consultar por número de animal: código AASSTTTT → trazabilidad completa del animal. */
  @Get('animal/:codigo')
  animal(@CurrentUser() user: AuthContext, @Param('codigo') codigo: string) {
    return this.trazabilidad.animal(user, codigo);
  }

  /** 01.6 Informe desposte: órdenes de producción entre `desde` y `hasta`, opcionalmente de un cliente. */
  @Get('desposte')
  desposte(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.desposte(user, desde, hasta, cliente);
  }

  /** Informe de producción de una OP. */
  @Get('desposte/:id')
  desposteDetalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.desposteDetalle(user, id);
  }

  /** Informe detallado de embalaje de una OP: una fila por etiqueta impresa. */
  @Get('desposte/:id/embalaje')
  desposteEmbalaje(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.desposteEmbalaje(user, id);
  }

  /** 01.6 Informe acondicionamiento: órdenes de acondicionamiento (OC) con su OT, mismas formas que el desposte. */
  @Get('acondicionamiento')
  acondicionamiento(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.acond.lista(user, desde, hasta, cliente);
  }

  @Get('acondicionamiento/:id')
  acondicionamientoDetalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.acond.detalle(user, id);
  }

  @Get('acondicionamiento/:id/embalaje')
  acondicionamientoEmbalaje(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.acond.embalaje(user, id);
  }
}
