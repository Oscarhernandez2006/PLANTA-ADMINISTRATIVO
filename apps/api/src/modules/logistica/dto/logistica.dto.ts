import { IsIn, IsOptional, IsUUID } from 'class-validator';

/** 07B Logística → Registrar: abre la orden de inventario (punteo) de una bodega. La fecha de
 * proceso siempre es la de hoy (calendario) y no se cambia después. */
export class CrearOrdenInventarioDto {
  @IsUUID('4', { message: 'Selecciona la bodega.' })
  bodegaId!: string;

  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  status?: 'activo' | 'inactivo';
}

/** 07B Logística → Editar información: bodega solo sin punteos; estado siempre; la fecha no. */
export class EditarOrdenInventarioDto {
  @IsOptional()
  @IsUUID('4', { message: 'Selecciona la bodega.' })
  bodegaId?: string;

  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  status?: 'activo' | 'inactivo';
}
