import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, MinLength, ValidateIf } from 'class-validator';

/* 08A Despacho → Registrar / Editar información de una orden de despacho (DC) y Guías de transporte. */

export const TIPOS_DC = ['caliente', 'frio', 'posta'] as const;
export type TipoDC = (typeof TIPOS_DC)[number];

/** Registrar O.D.: tipo de despacho, cliente (y tienda si es posta a una tienda), estado. Las
 * fechas de registro y de proceso siempre son las de hoy. */
export class CrearOrdenDespachoDto {
  @IsIn(TIPOS_DC, { message: 'Selecciona el tipo de despacho.' })
  tipo!: TipoDC;

  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId!: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsUUID('4', { message: 'La tienda no es válida.' })
  tiendaId?: string | null;

  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  status?: 'activo' | 'inactivo';
}

/** Editar información: tipo, cliente y tienda solo mientras no haya nada registrado; estado
 * activo/inactivo mientras la orden no esté alistada (cerrada). */
export class EditarOrdenDespachoDto {
  @IsOptional()
  @IsIn(TIPOS_DC)
  tipo?: TipoDC;

  @IsOptional()
  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsUUID('4', { message: 'La tienda no es válida.' })
  tiendaId?: string | null;

  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  status?: 'activo' | 'inactivo';
}

/** Agregar guía de transporte: el vehículo y la orden de despacho (remisión) que lleva. Con
 * remisiones por tienda, `pickingIds` son las tiendas que van en este camión (vacío = todas las
 * que aún no tienen guía). */
export class CrearGuiaTransporteDto {
  @IsUUID('4', { message: 'Selecciona la orden de despacho.' })
  canalDispatchOrderId!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('4', { each: true })
  pickingIds?: string[];

  @IsString()
  @MinLength(2, { message: 'Escribe el tipo de vehículo.' })
  @MaxLength(60)
  tipoVehiculo!: string;

  @IsString()
  @MinLength(3, { message: 'Escribe la placa.' })
  @MaxLength(20)
  placa!: string;

  @IsString()
  @MinLength(3, { message: 'Escribe el nombre del conductor.' })
  @MaxLength(120)
  conductor!: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  cedula?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacion?: string;
}

export class EliminarGuiaTransporteDto {
  @IsString()
  @Length(4, 12, { message: 'Ingresa el PIN del supervisor.' })
  pin!: string;
}
