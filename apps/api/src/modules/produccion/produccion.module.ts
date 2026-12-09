import { Module } from '@nestjs/common';
import { PreparacionService } from './preparacion.service';
import { OrdenesProduccionService } from './ordenes-produccion.service';
import { ProduccionController } from './produccion.controller';

/** 04. Orden de producción: preparación de tiendas (y más adelante listar/registrar/editar). */
@Module({
  controllers: [ProduccionController],
  providers: [PreparacionService, OrdenesProduccionService],
})
export class ProduccionModule {}
