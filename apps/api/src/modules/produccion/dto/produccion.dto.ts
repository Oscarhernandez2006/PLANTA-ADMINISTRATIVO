import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';

/** Asignar (o reemplazar) la cantidad de canales de una tienda en la preparación de la OP. */
export class AsignarTiendaDto {
  @IsUUID('4')
  tiendaId!: string;

  @IsInt()
  @Min(1, { message: 'La cantidad debe ser mayor a cero.' })
  cantidad!: number;
}

/** 04.2 Registrar: abre una OP (desposte, desde una OD de Canal Fría) o una OC (acondicionamiento: crea la OT del cliente y la OC ligada).
 * La fecha de proceso siempre es la de hoy (calendario) y no se cambia después. */
export class CrearOrdenProduccionDto {
  @IsIn(['desposte', 'acondicionamiento'], { message: 'El proceso debe ser desposte o acondicionamiento.' })
  servicio!: 'desposte' | 'acondicionamiento';

  /** Desposte: OD de la que salen las canales. */
  @IsOptional()
  @IsUUID('4', { message: 'Selecciona la orden de despacho de Canal Fría.' })
  trasladoId?: string;

  /** Acondicionamiento: cliente de la OT que se abre junto con la OC. */
  @IsOptional()
  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId?: string;

  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  status?: 'activo' | 'inactivo';

  /** Solo acondicionamiento. */
  @IsOptional()
  @IsIn(['inyectado', 'porcionado'])
  proceso?: 'inyectado' | 'porcionado';
  /** Fecha de sacrificio fijada a mano (YYYY-MM-DD). Vacía/null = la estación la calcula. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsDateString({}, { message: 'La fecha de sacrificio no es válida.' })
  fechaSacrificio?: string | null;

  /** Fecha de proceso (YYYY-MM-DD): hoy o mañana (turno nocturno). Vacía = hoy. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsDateString({}, { message: 'La fecha de proceso no es válida.' })
  processDate?: string | null;

  /** Motivo opcional (queda en la bitácora de la orden). */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;

  /** El usuario ya confirmó los avisos (p. ej. otra orden del mismo cliente hoy). */
  @IsOptional()
  @IsBoolean()
  confirmado?: boolean;
}

/** Registro en lote: varias órdenes de una vez (cada una con su OD/OT). */
export class CrearLoteOrdenesDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CrearOrdenProduccionDto)
  items!: CrearOrdenProduccionDto[];
}

/**
 * 04.5 Editar información. Servicio y cliente solo cambian sin movimientos; el estado siempre;
 * la fecha de proceso nunca (es la del día en que se creó).
 * En acondicionamiento también se abre/cierra la OT (cerrada = la OC sale en Operativo).
 */
export class EditarOrdenProduccionDto {
  @IsOptional()
  @IsIn(['desposte', 'acondicionamiento'])
  servicio?: 'desposte' | 'acondicionamiento';

  /** Desposte: OD (cambia el cliente con ella). */
  @IsOptional()
  @IsUUID('4', { message: 'Selecciona la orden de despacho de Canal Fría.' })
  trasladoId?: string;

  /** Acondicionamiento: cliente de la OT y la OC. */
  @IsOptional()
  @IsUUID('4', { message: 'Selecciona el cliente.' })
  clienteId?: string;

  /** Estado de la orden: activo = abierta; facturado = cerrada (igual que la estación); inactivo se acepta por compatibilidad y equivale a cerrada. */
  @IsOptional()
  @IsIn(['activo', 'facturado', 'inactivo'])
  status?: 'activo' | 'facturado' | 'inactivo';

  @IsOptional()
  @IsIn(['inyectado', 'porcionado'])
  proceso?: 'inyectado' | 'porcionado';

  /** Acondicionamiento: estado de la OT (activo = abierta en la estación, facturado = cerrada, inactivo = no sale en la estación). */
  @IsOptional()
  @IsIn(['activo', 'facturado', 'inactivo'])
  otStatus?: 'activo' | 'facturado' | 'inactivo';
  /** Fecha de sacrificio fijada a mano (YYYY-MM-DD). Vacía/null = la estación la calcula. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null && v !== '')
  @IsDateString({}, { message: 'La fecha de sacrificio no es válida.' })
  fechaSacrificio?: string | null;

  /** Fecha de proceso (YYYY-MM-DD), a lo sumo un día antes o después de la de registro. */
  @IsOptional()
  @IsDateString({}, { message: 'La fecha de proceso no es válida.' })
  processDate?: string;

  /** Acondicionamiento: poner la OT en el mismo tipo (porcionado/inyectado) que la OC. */
  @IsOptional()
  @IsBoolean()
  alinearOT?: boolean;

  /** Acondicionamiento: sacar la OC de una OT compartida abriéndole una OT propia (solo sin etiquetas). */
  @IsOptional()
  @IsBoolean()
  otPropia?: boolean;

  /** Al cerrar: cerrar también las canastillas con producto que sigan abiertas. */
  @IsOptional()
  @IsBoolean()
  cerrarCanastillas?: boolean;

  /** El usuario ya confirmó los avisos (reabrir con canastillas despachadas, etc.). */
  @IsOptional()
  @IsBoolean()
  confirmado?: boolean;

  /** Motivo (queda en la bitácora; obligatorio al reabrir, anular o mover fechas con etiquetas). */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;
}

/** Anular una orden (solo sin etiquetas): motivo obligatorio. */
export class AnularOrdenProduccionDto {
  @IsString()
  @MinLength(5, { message: 'Escribe el motivo de la anulación (mínimo 5 letras).' })
  @MaxLength(300)
  motivo!: string;
}

/** Cierre en lote desde la lista de Editar. */
export class CerrarLoteOrdenesDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => OrdenRefDto)
  items!: OrdenRefDto[];

  @IsOptional()
  @IsBoolean()
  cerrarCanastillas?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;
}

export class OrdenRefDto {
  @IsIn(['desposte', 'acondicionamiento'])
  servicio!: 'desposte' | 'acondicionamiento';

  @IsUUID('4')
  id!: string;
}
