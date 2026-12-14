import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GeneralProductosService } from './general-productos.service';

/** 08B Inventario → 01.8.1 General productos: cliente → producto → orden → empaques. */
@UseGuards(JwtAuthGuard)
@Controller('inventario/general-productos')
export class GeneralProductosController {
  constructor(private readonly service: GeneralProductosService) {}

  @Get()
  clientes(@CurrentUser() user: AuthContext) {
    return this.service.clientes(user);
  }

  /** 2.0: kardex de movimientos, inventario a una fecha y comparación entre dos fechas (van antes de ':clienteId/:codigo'). */
  @Get(':clienteId/kardex')
  kardex(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Query('codigo') codigo?: string, @Query('dias') dias?: string) {
    return this.service.kardex(user, clienteId, codigo, dias ? Number(dias) : undefined);
  }

  @Get(':clienteId/a-fecha')
  aFecha(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Query('fecha') fecha: string) {
    return this.service.aFecha(user, clienteId, fecha ?? '');
  }

  @Get(':clienteId/comparar')
  comparar(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Query('a') a: string, @Query('b') b: string) {
    return this.service.comparar(user, clienteId, a ?? '', b ?? '');
  }

  @Get(':clienteId')
  productos(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string) {
    return this.service.productos(user, clienteId);
  }

  @Get(':clienteId/:codigo')
  ordenes(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Param('codigo') codigo: string) {
    return this.service.ordenes(user, clienteId, codigo);
  }

  @Get(':clienteId/:codigo/:orden')
  empaques(@CurrentUser() user: AuthContext, @Param('clienteId', ParseUUIDPipe) clienteId: string, @Param('codigo') codigo: string, @Param('orden') orden: string) {
    return this.service.empaques(user, clienteId, codigo, orden);
  }
}
