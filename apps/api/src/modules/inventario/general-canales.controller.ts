import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GeneralCanalesService, TrasladoCanalesDto } from './general-canales.service';

/** 08B Inventario → General canales: `:modo` = cliente | bodega → tipo de pieza → orden → piezas; traslado entre bodegas. */
@UseGuards(JwtAuthGuard)
@Controller('inventario/general-canales')
export class GeneralCanalesController {
  constructor(private readonly service: GeneralCanalesService) {}

  @Post('traslado')
  trasladar(@CurrentUser() user: AuthContext, @Body() dto: TrasladoCanalesDto) {
    return this.service.trasladar(user, dto);
  }

  @Get(':modo')
  grupos(@CurrentUser() user: AuthContext, @Param('modo') modo: string) {
    return this.service.grupos(user, modo);
  }

  @Get(':modo/:id')
  productos(@CurrentUser() user: AuthContext, @Param('modo') modo: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.productos(user, modo, id);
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
