import { Module } from '@nestjs/common';
import { DespachoController, DespachoProductosController } from './despacho.controller';
import { GuiasTransporteController, OrdenesDespachoController } from './ordenes-despacho.controller';
import { GuiasTransporteService } from './guias-transporte.service';
import { InformesCanalesService } from './informes-canales.service';
import { InformesProductosService } from './informes-productos.service';
import { OrdenesDespachoService } from './ordenes-despacho.service';
import { InformesService } from '../informes/informes.service';
import { IntegracionDespachosController } from './integracion-despachos.controller';

/** 08A Despacho: órdenes de despacho (listar, registrar, editar), guías de transporte e informes. */
@Module({
  controllers: [OrdenesDespachoController, GuiasTransporteController, DespachoController, DespachoProductosController, IntegracionDespachosController],
  providers: [OrdenesDespachoService, GuiasTransporteService, InformesCanalesService, InformesProductosService, InformesService],
  exports: [InformesCanalesService, InformesProductosService, OrdenesDespachoService],
})
export class DespachoModule {}
