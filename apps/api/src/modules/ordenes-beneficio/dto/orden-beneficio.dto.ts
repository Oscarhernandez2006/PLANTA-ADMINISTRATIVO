import { ArrayNotEmpty, IsArray, IsBoolean, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, Min } from 'class-validator';
import { OrdenBeneficioStatus } from '@prisma/client';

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

/** 02.2 Editar: cliente, guía y estado (activo = guía abierta, inactivo = cerrada). */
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