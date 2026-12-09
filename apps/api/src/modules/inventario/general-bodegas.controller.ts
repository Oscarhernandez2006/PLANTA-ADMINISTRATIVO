import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GeneralBodegasService, TrasladoBodegaDto } from './general-bodegas.service';

/** 08B Inventario → General productos → por bodega: bodega → producto → orden → canastillas, y traslado entre bodegas. */
@UseGuards(JwtAuthGuard)
@Controller('inventario/general-bodegas')
export class GeneralBodegasController {
  constructor(private readonly service: GeneralBodegasService) {}

  @Get()
  bodegas(@CurrentUser() user: AuthContext) {
    return this.service.bodegas(user);
  }

  /** Bodegas activas (cliente - bodega) para elegir el destino de un traslado. */
  @Get('destinos')
  destinos(@CurrentUser() user: AuthContext) {
    return this.service.destinos(user);
  }

  @Post('traslado')
  trasladar(@CurrentUser() user: AuthContext, @Body() dto: TrasladoBodegaDto) {
    return this.service.trasladar(user, dto);
  }

  @Get(':bodegaId')
  productos(@CurrentUser() user: AuthContext, @Param('bodegaId', ParseUUIDPipe) bodegaId: string) {
    return this.service.productos(user, bodegaId);
  }

  @Get(':bodegaId/:codigo')
  ordenes(@CurrentUser() user: AuthContext, @Param('bodegaId', ParseUUIDPipe) bodegaId: string, @Param('codigo') codigo: string) {
    return this.service.ordenes(user, bodegaId, codigo);
  }

  @Get(':bodegaId/:codigo/:orden')
  canastillas(@CurrentUser() user: AuthContext, @Param('bodegaId', ParseUUIDPipe) bodegaId: string, @Param('codigo') codigo: string, @Param('orden') orden: string) {
    return this.service.canastillas(user, bodegaId, codigo, orden);
  }
}
