import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CrearOrdenInventarioDto, EditarOrdenInventarioDto } from './dto/logistica.dto';
import { LogisticaService, MODULO_LOGISTICA_EDITAR, MODULO_PUNTEO_EDITAR, MODULO_PUNTEO_LISTAR } from './logistica.service';

/** 07B Logística: órdenes de inventario (punteo por bodega) del administrativo. */
@UseGuards(JwtAuthGuard)
@Controller('logistica/ordenes-inventario')
export class LogisticaController {
  constructor(private readonly service: LogisticaService) {}

  /** Listar: OI por rango de fecha de proceso y cliente. */
  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.listar(user, desde, hasta, cliente);
  }

  /** Registrar: clientes/bodegas con inventario y próximo número. */
  @Get('candidatos')
  candidatos(@CurrentUser() user: AuthContext) {
    return this.service.candidatos(user);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearOrdenInventarioDto) {
    return this.service.crear(user, { ...dto, productionOrderId: undefined });
  }

  /** Editar información: misma lista con permiso de editar, la OI con sus opciones y el guardado. */
  @Get('editar')
  listarParaEditar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.listar(user, desde, hasta, cliente, MODULO_LOGISTICA_EDITAR);
  }

  @Get('editar/:id')
  paraEditar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.paraEditar(user, id);
  }

  @Patch('editar/:id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarOrdenInventarioDto) {
    return this.service.editar(user, id, dto);
  }

  /** Inventario logística de la OI: por producto y sus canastillas. */
  @Get(':id')
  detalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detalle(user, id);
  }
}

/**
 * 08B Inventario → Punteo por lote: la misma orden de inventario, pero por orden de producción
 * (desposte): se escoge el lote y se puntea todo lo que salió de él y sigue en inventario.
 */
@UseGuards(JwtAuthGuard)
@Controller('inventario/punteo-lote')
export class PunteoLoteController {
  constructor(private readonly service: LogisticaService) {}

  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.listar(user, desde, hasta, cliente, MODULO_PUNTEO_LISTAR, 'op');
  }

  /** Registrar: lotes (OP cerradas) con canastillas en inventario y próximo número. */
  @Get('candidatos')
  candidatos(@CurrentUser() user: AuthContext) {
    return this.service.candidatosOP(user);
  }

  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearOrdenInventarioDto) {
    return this.service.crear(user, { ...dto, bodegaId: undefined });
  }

  @Get('editar')
  listarParaEditar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.service.listar(user, desde, hasta, cliente, MODULO_PUNTEO_EDITAR, 'op');
  }

  @Get('editar/:id')
  paraEditar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.paraEditar(user, id, 'op');
  }

  @Patch('editar/:id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarOrdenInventarioDto) {
    return this.service.editar(user, id, dto, 'op');
  }

  @Get(':id')
  detalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detalle(user, id, MODULO_PUNTEO_LISTAR);
  }
}