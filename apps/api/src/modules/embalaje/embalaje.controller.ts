import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString, IsUUID, Length, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { EtiquetasService } from './etiquetas.service';

class EliminarEtiquetaDto {
  @IsString()
  @Length(4, 12, { message: 'Ingresa el PIN del supervisor.' })
  pin!: string;

  /** 2.0: motivo obligatorio (queda con quién pidió y qué supervisor autorizó). */
  @IsString()
  @MinLength(5, { message: 'Escribe el motivo de la eliminación (mínimo 5 letras).' })
  @MaxLength(300)
  motivo!: string;
}

class EliminarPiezasDto extends EliminarEtiquetaDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Selecciona al menos una pieza.' })
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  ids!: string[];
}

class PinDto {
  @IsString()
  @Length(4, 12, { message: 'Ingresa el PIN del supervisor.' })
  pin!: string;
}

class IdsPinDto extends PinDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true })
  ids!: string[];
}

class RestaurarEtiquetaDto {
  @IsString()
  @MinLength(5, { message: 'Escribe el motivo (mínimo 5 letras).' })
  @MaxLength(300)
  motivo!: string;
}

class BuscarAvanzadoDto {
  @IsOptional() @IsString() orden?: string;
  @IsOptional() @IsString() producto?: string;
  @IsOptional() @IsString() tienda?: string;
  @IsOptional() @IsString() fecha?: string;
  @IsOptional() @IsString() canastilla?: string;
  @IsOptional() @IsString() precinto?: string;
  @IsOptional() @IsString() tipo?: string;
}

class EliminarPendientesDto extends EliminarEtiquetaDto {

  @IsArray()
  @ArrayMinSize(1, { message: 'Selecciona al menos una etiqueta.' })
  @ArrayMaxSize(2000)
  @IsUUID('4', { each: true })
  ids!: string[];
}

/** 07 Embalaje → 07.2 Consultar etiqueta (con eliminación), 07.4 Etiquetas por vencer y 07.5 Etiquetas pendientes. */
@UseGuards(JwtAuthGuard)
@Controller('embalaje/etiquetas')
export class EmbalajeController {
  constructor(private readonly service: EtiquetasService) {}

  /** Por código de barras/QR: la etiqueta, o la canastilla con sus piezas para elegir una. */
  @Get('buscar')
  buscar(@CurrentUser() user: AuthContext, @Query('codigo') codigo: string) {
    return this.service.buscar(user, codigo);
  }

  /** 2.0: búsqueda sin código (orden, producto, tienda, fecha, canastilla, precinto). */
  @Get('buscar-avanzado')
  buscarAvanzado(@CurrentUser() user: AuthContext, @Query() q: BuscarAvanzadoDto) {
    return this.service.buscarAvanzado(user, q);
  }

  /** 2.0: elimina varias piezas elegidas con un PIN y motivo. */
  @Post('eliminar-piezas')
  eliminarPiezas(@CurrentUser() user: AuthContext, @Body() dto: EliminarPiezasDto) {
    return this.service.eliminarPiezas(user, dto.ids, dto.pin, dto.motivo);
  }

  /** Etiquetas en inventario vencidas o que vencen en `dias` días (3 por defecto). */
  @Get('por-vencer')
  porVencer(@CurrentUser() user: AuthContext, @Query('dias') dias?: string, @Query('cliente') cliente?: string) {
    return this.service.porVencer(user, dias, cliente);
  }

  /** Paquetes que no quedaron en canastilla cerrada, por orden. */
  @Get('pendientes')
  pendientes(@CurrentUser() user: AuthContext) {
    return this.service.pendientes(user);
  }

  /** Elimina varias etiquetas pendientes con un solo PIN (POST porque DELETE con cuerpo grande no es portable). */
  @Post('pendientes/eliminar')
  eliminarPendientes(@CurrentUser() user: AuthContext, @Body() dto: EliminarPendientesDto) {
    return this.service.eliminarPendientes(user, dto.ids, dto.pin, dto.motivo);
  }

  /** 2.0: cierra una canastilla abierta con piezas como lo haría la estación (permiso cerrar + PIN). */
  @Post('pendientes/canastillas/:id/cerrar')
  cerrarCanastillaPendiente(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PinDto) {
    return this.service.cerrarCanastillaPendiente(user, id, dto.pin);
  }

  /** 2.0: borra canastillas abiertas vacías (sin piezas ni uso). */
  @Post('pendientes/canastillas/limpiar')
  limpiarCanastillasVacias(@CurrentUser() user: AuthContext, @Body() dto: IdsPinDto) {
    return this.service.limpiarCanastillasVacias(user, dto.ids, dto.pin);
  }

  /** Hoja de vida completa de la etiqueta. */
  @Get(':id/trazabilidad')
  trazabilidad(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.trazabilidad(user, id);
  }

  /** Elimina del inventario una canastilla completa con todos sus paquetes (quedan marcados). */
  @Delete('canastillas/:id')
  eliminarCanastilla(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EliminarEtiquetaDto) {
    return this.service.eliminarCanastilla(user, id, dto.pin, dto.motivo);
  }

  /** Elimina la etiqueta del inventario (queda marcada; su hoja de vida se conserva). */
  @Delete(':id')
  eliminar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EliminarEtiquetaDto) {
    return this.service.eliminar(user, id, dto.pin, dto.motivo);
  }

  /** 2.0: deshace la eliminación (permiso deshacer). */
  @Post(':id/restaurar')
  restaurar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RestaurarEtiquetaDto) {
    return this.service.restaurar(user, id, dto.motivo);
  }
}
