import { Body, Controller, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import type { AuthContext } from '../../common/auth/auth-context';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CrearOrdenBeneficioDto, EditarOrdenBeneficioDto, MoverAnimalesDto } from './dto/orden-beneficio.dto';
import { CrearLoteDto, EliminarOrdenDto, PlanearDto, RepartirGuiaDto } from './dto/registrar-ob.dto';
import { MoverAnimalesService } from './mover-animales.service';
import { RegistrarObService } from './registrar-ob.service';
import { OrdenesBeneficioService } from './ordenes-beneficio.service';

@UseGuards(JwtAuthGuard)
@Controller('ordenes-beneficio')
export class OrdenesBeneficioController {
  constructor(
    private readonly service: OrdenesBeneficioService,
    private readonly mover: MoverAnimalesService,
    private readonly registrar: RegistrarObService,
  ) {}

  /** 02.2 Editar: órdenes entre `desde` y `hasta` (YYYY-MM-DD). */
  @Get()
  listar(@CurrentUser() user: AuthContext, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('para') para?: string) {
    return this.service.listar(user, desde, hasta, para === 'mover' ? 'mover' : para === 'canal' ? 'canal' : 'editar');
  }

  /** Clientes y guías con animales disponibles para abrir órdenes. */
  @Get('candidatos')
  candidatos(@CurrentUser() user: AuthContext) {
    return this.service.candidatos(user);
  }

  /** Animales libres de una guía (en orden de pesaje) para repartirlos en órdenes. */
  @Get('guia-animales')
  animalesLibres(@CurrentUser() user: AuthContext, @Query('guia') guia: string) {
    return this.service.animalesLibres(user, guia);
  }

  /** Abre varias órdenes de una guía con los animales escogidos para cada una (todo o nada). */
  @Post('repartir')
  repartir(@CurrentUser() user: AuthContext, @Body() dto: RepartirGuiaDto) {
    return this.service.repartir(user, dto);
  }

  /** Próximo consecutivo OB y fecha de planta. */
  @Get('siguiente')
  siguiente(@CurrentUser() user: AuthContext) {
    return this.service.siguiente(user);
  }

  /** Registrar OB 2.0: órdenes de la jornada (y abiertas de días anteriores) con el avance por estación. */
  @Get('dia')
  dia(@CurrentUser() user: AuthContext, @Query('fecha') fecha?: string) {
    return this.registrar.dia(user, fecha);
  }

  /** Abre varias órdenes de una vez (una por guía / parte). */
  @Post('lote')
  crearLote(@CurrentUser() user: AuthContext, @Body() dto: CrearLoteDto) {
    return this.registrar.crearLote(user, dto);
  }

  /** Planeación del día: posición prevista y corral de salida. */
  @Patch('planear')
  planear(@CurrentUser() user: AuthContext, @Body() dto: PlanearDto) {
    return this.registrar.planear(user, dto);
  }

  /** Id de una orden por su número (para abrir /editar?ob=27). */
  @Get('por-referencia/:ref')
  porReferencia(@CurrentUser() user: AuthContext, @Param('ref', ParseIntPipe) ref: number) {
    return this.service.porReferencia(user, ref);
  }

  /** Una orden con sus opciones de cliente/guía. */
  @Get(':id')
  detalle(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detalle(user, id);
  }

  /** Mover animales: animales de la orden (movibles o no) y órdenes que pueden recibirlos. */
  @Get(':id/mover')
  opcionesMover(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.mover.opciones(user, id);
  }

  /** Mover animales a otra orden. */
  @Post(':id/mover')
  moverAnimales(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MoverAnimalesDto) {
    return this.mover.mover(user, id, dto);
  }

  /** 02.1 Registrar: abre una orden de beneficio. */
  @Post()
  crear(@CurrentUser() user: AuthContext, @Body() dto: CrearOrdenBeneficioDto) {
    return this.service.crear(user, dto);
  }

  /** 02.2 Editar: cambia cliente, guía o estado. */
  @Patch(':id')
  editar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditarOrdenBeneficioDto) {
    return this.service.editar(user, id, dto);
  }
  /** Bitácora de la orden. */
  @Get(':id/bitacora')
  bitacora(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.registrar.bitacora(user, id);
  }

  /** Elimina una orden sin animales sacrificados (acción "eliminar" del módulo Registrar). */
  @Delete(':id')
  eliminar(@CurrentUser() user: AuthContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EliminarOrdenDto) {
    return this.registrar.eliminar(user, id, dto);
  }
}