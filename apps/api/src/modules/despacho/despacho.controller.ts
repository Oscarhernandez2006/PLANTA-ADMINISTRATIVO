import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { InformesCanalesService } from './informes-canales.service';
import { InformesProductosService } from './informes-productos.service';

/** 08A Despacho → 01.7 Informes (canal caliente / canal fría). */
@UseGuards(JwtAuthGuard)
@Controller('despacho/informes/canales')
export class DespachoController {
  constructor(private readonly service: InformesCanalesService) {}


  /** Órdenes DC del tipo (`caliente` | `frio`) por rango de fecha de proceso y cliente. */
  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('tipo') tipo = 'caliente', @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.listar(user, tipo, desde, hasta, cliente);
  }

  /** La OD (traslado de canales a sala) de una OP con la forma de una DC de canal fría: reporte de traslado de canales. */
  @Get('traslado-op/:opId')
  trasladoOD(@CurrentUser() user: AuthContext, @Param('opId', ParseUUIDPipe) opId: string) {
    return this.service.detalleTrasladoOD(user, opId);
  }

  /** Consolidado "control mermas y frío" de todas las órdenes del filtro (Excel por remisión / total). */
  @Get('consolidado')
  consolidado(@CurrentUser() user: AuthContext, @Query('tipo') tipo = 'caliente', @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.consolidado(user, tipo, desde, hasta, cliente);
  }

  /** Detalle pieza por pieza de una DC (datos de los reportes de traslado y de despacho a cliente). */
  @Get(':id')
  detalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detalle(user, id);
  }
}

/** 08A Despacho → 01.7 Informes → Productos (DC de posta). */
@UseGuards(JwtAuthGuard)
@Controller('despacho/informes/productos')
export class DespachoProductosController {
  constructor(private readonly service: InformesProductosService) {}

  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.listar(user, desde, hasta, cliente);
  }

  /** Consolidado de todas las órdenes del filtro con su detalle (Excel por remisión / total). */
  @Get('consolidado')
  consolidado(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string, @Query('detalle') detalle?: string) {
    return this.service.consolidado(user, desde, hasta, cliente, detalle === '1');
  }

  @Get(':id')
  detalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detalle(user, id);
  }
}