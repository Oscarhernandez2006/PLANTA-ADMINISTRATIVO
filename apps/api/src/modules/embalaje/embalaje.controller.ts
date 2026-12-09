import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { IsString, Length } from 'class-validator';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EtiquetasService } from './etiquetas.service';

class EliminarEtiquetaDto {
  @IsString()
  @Length(4, 12, { message: 'Ingresa el PIN del supervisor.' })
  pin!: string;
}

/** 07 Embalaje → 07.2 Consultar etiqueta (con eliminación) y 07.4 Etiquetas por vencer. */
@UseGuards(JwtAuthGuard)
@Controller('embalaje/etiquetas')
export class EmbalajeController {
  constructor(private readonly service: EtiquetasService) {}

  /** Por código de barras/QR: la etiqueta, o la canastilla con sus piezas para elegir una. */
  @Get('buscar')
  buscar(@CurrentUser() user: AuthContext, @Query('codigo') codigo: string) {
    return this.service.buscar(user, codigo);
  }

  /** Etiquetas en inventario vencidas o que vencen en `dias` días (3 por defecto). */
  @Get('por-vencer')
  porVencer(@CurrentUser() user: AuthContext, @Query('dias') dias?: string, @Query('cliente') cliente?: string) {
    return this.service.porVencer(user, dias, cliente);
  }

  /** Hoja de vida completa de la etiqueta. */
  @Get(':id/trazabilidad')
  trazabilidad(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.trazabilidad(user, id);
  }

  /** Elimina la etiqueta del inventario (queda marcada; su hoja de vida se conserva). */
  @Delete(':id')
  eliminar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EliminarEtiquetaDto) {
    return this.service.eliminar(user, id, dto.pin);
  }
}
