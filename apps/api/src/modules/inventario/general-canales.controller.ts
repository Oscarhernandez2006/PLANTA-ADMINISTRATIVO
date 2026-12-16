import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CambioCavaDto, GeneralCanalesService, TrasladoCanalesDto } from './general-canales.service';

/** 08B Inventario → General canales: `:modo` = cliente | bodega → tipo de pieza → orden → piezas; traslado entre bodegas. */
@UseGuards(JwtAuthGuard)
@Controller('inventario/general-canales')
export class GeneralCanalesController {
  constructor(private readonly service: GeneralCanalesService) {}

  @Post('traslado')
  trasladar(@CurrentUser() user: AuthContext, @Body() dto: TrasladoCanalesDto) {
    return this.service.trasladar(user, dto);
  }

  /** Canales de una orden de beneficio (solo lectura) para verlas desde el inventario. Va antes de `:modo/:id`. */
  @Get('orden/:obId')
  ordenBeneficio(@CurrentUser() user: AuthContext, @Param('obId', ParseUUIDPipe) obId: string) {
    return this.service.ordenBeneficio(user, obId);
  }

  @Get(':modo')
  grupos(@CurrentUser() user: AuthContext, @Param('modo') modo: string) {
    return this.service.grupos(user, modo);
  }

  @Get(':modo/:id')
  productos(@CurrentUser() user: AuthContext, @Param('modo') modo: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.productos(user, modo, id);
  }

  @Post('cambio-cava')
  cambiarCava(@CurrentUser() user: AuthContext, @Body() dto: CambioCavaDto) {
    return this.service.cambiarCava(user, dto);
  }

  /** Kardex de canales del cliente/bodega (opcional por tipo de pieza) en los últimos N días. */
  @Get(':modo/:id/kardex')
  kardex(@CurrentUser() user: AuthContext, @Param('modo') modo: string, @Param('id', ParseUUIDPipe) id: string, @Query('codigo') codigo?: string, @Query('dias', new ParseIntPipe({ optional: true })) dias?: number) {
    return this.service.kardex(user, modo, id, codigo, dias);
  }

  /** Existencia de canales al cierre de un día. */
  @Get(':modo/:id/a-fecha')
  aFecha(@CurrentUser() user: AuthContext, @Param('modo') modo: string, @Param('id', ParseUUIDPipe) id: string, @Query('fecha') fecha = '') {
    return this.service.aFecha(user, modo, id, fecha);
  }

  /** Comparación de la existencia entre dos fechas. */
  @Get(':modo/:id/comparar')
  comparar(@CurrentUser() user: AuthContext, @Param('modo') modo: string, @Param('id', ParseUUIDPipe) id: string, @Query('a') a = '', @Query('b') b = '') {
    return this.service.comparar(user, modo, id, a, b);
  }

  @Get(':modo/:id/:codigo')
  ordenes(@CurrentUser() user: AuthContext, @Param('modo') modo: string, @Param('id', ParseUUIDPipe) id: string, @Param('codigo') codigo: string) {
    return this.service.ordenes(user, modo, id, codigo);
  }

  @Get(':modo/:id/:codigo/:orden')
  piezas(@CurrentUser() user: AuthContext, @Param('modo') modo: string, @Param('id', ParseUUIDPipe) id: string, @Param('codigo') codigo: string, @Param('orden') orden: string) {
    return this.service.piezas(user, modo, id, codigo, orden);
  }
}
