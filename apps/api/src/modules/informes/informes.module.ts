import { Module } from '@nestjs/common';
import { InformesController, TrazabilidadPublicaController } from './informes.controller';
import { InformesService } from './informes.service';
import { TrazabilidadService } from './trazabilidad.service';
import { InformeAcondicionamientoService } from './informe-acondicionamiento.service';
import { ConsolidadoHistoricoService } from './consolidado-historico.service';
import { InformeDesposteService } from './informe-desposte.service';

/** Informes del administrativo (02.0 Informe sacrificio, …). */
@Module({
  controllers: [InformesController, TrazabilidadPublicaController],
  providers: [InformesService, TrazabilidadService, InformeAcondicionamientoService, ConsolidadoHistoricoService, InformeDesposteService],
  exports: [InformeDesposteService, InformeAcondicionamientoService],
})
export class InformesModule {}
