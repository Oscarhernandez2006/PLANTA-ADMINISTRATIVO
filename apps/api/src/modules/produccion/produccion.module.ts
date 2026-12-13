import { Module } from '@nestjs/common';
import { PreparacionService } from './preparacion.service';
import { OrdenesProduccionService } from './ordenes-produccion.service';
import { ProduccionController } from './produccion.controller';
import { InformesModule } from '../informes/informes.module';

/** 04. Orden de producción: preparación de tiendas (y más adelante listar/registrar/editar). */
@Module({
  imports: [InformesModule],
  controllers: [ProduccionController],
  providers: [PreparacionService, OrdenesProduccionService],
})
export class ProduccionModule {}
