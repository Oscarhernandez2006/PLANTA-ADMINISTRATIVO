import { ArrayNotEmpty, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, Min, ValidateIf } from 'class-validator';
import { OrdenBeneficioStatus, SubproductoDestino } from '@prisma/client';

export class CrearOrdenBeneficioDto {
  @IsString()
  @Length(1, 200, { message: 'Cliente requerido.' })
  cliente!: string;

  @IsString()
  @Length(1, 60, { message: 'Guía requerida.' })
  guia!: string;

  /** Animales de la guía que van en la orden; sin valor se toman todos los disponibles. */
  @IsOptional()
  @IsInt()
  @Min(1, { message: 'La cantidad debe ser mayor a cero.' })
  animalCount?: number;

  @IsOptional()
  @IsEnum(OrdenBeneficioStatus, { message: 'Estado inválido.' })
  status?: OrdenBeneficioStatus;
}

/** 02.2 Editar 2.0: cliente, guía, estado, fecha, cantidad (misma guía), observaciones, subproductos, cabeza y patas y planeación del día. */
export class EditarOrdenBeneficioDto {
  @IsOptional()
  @IsString()
  @Length(1, 200, { message: 'Cliente requerido.' })
  cliente?: string;

  @IsOptional()
  @IsString()
  @Length(1, 60, { message: 'Guía requerida.' })
  guia?: string;

  @IsOptional()
  @IsEnum(OrdenBeneficioStatus, { message: 'Estado inválido.' })
  status?: OrdenBeneficioStatus;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha debe tener el formato AAAA-MM-DD.' })
  date?: string;

  @IsOptional()
  @IsInt()
  @Min(1, { message: 'La cantidad debe ser mayor a cero.' })
  animalCount?: number;

  @IsOptional()
  @ValidateIf((_, v) => v != null)
  @IsString()
  @MaxLength(500)
  observaciones?: string | null;

  @IsOptional()
  @IsEnum(SubproductoDestino, { message: 'Destino de subproductos inválido.' })
  subproductoDestino?: SubproductoDestino;

  @IsOptional()
  @IsBoolean()
  cabezasPatas?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v != null)
  @IsInt()
  @Min(1)
  ordenDia?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v != null)
  @IsString()
  @MaxLength(40)
  corralSalida?: string | null;

  /** Motivo opcional que queda en la bitácora junto con los cambios. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  motivo?: string;
}

/** Mover animales: uno o varios (ids de Peso en Pie) o todos los que aún no se han sacrificado. */
export class MoverAnimalesDto {
  @IsUUID('4', { message: 'Orden destino inválida.' })
  destinoId!: string;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('4', { each: true })
  pieIds?: string[];

  @IsOptional()
  @IsBoolean()
  todos?: boolean;
}