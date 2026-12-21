import { ArrayMaxSize, ArrayNotEmpty, IsArray, IsEnum, IsInt, IsOptional, IsString, IsUUID, Length, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { OrdenBeneficioStatus } from '@prisma/client';

/* Registrar OB 2.0: abrir varias órdenes de una vez, eliminar una orden sin sacrificar y planear
 * el día (posición prevista y corral de salida). */

export class ItemLoteDto {
  @IsString()
  @Length(1, 200, { message: 'Cliente requerido.' })
  cliente!: string;

  @IsString()
  @Length(1, 60, { message: 'Guía requerida.' })
  guia!: string;

  /** Animales de la guía que van en la orden; sin valor, todos los disponibles. */
  @IsOptional()
  @IsInt()
  @Min(1, { message: 'La cantidad debe ser mayor a cero.' })
  animalCount?: number;

  @IsOptional()
  @IsEnum(OrdenBeneficioStatus, { message: 'Estado inválido.' })
  status?: OrdenBeneficioStatus;
}

export class CrearLoteDto {
  @IsArray()
  @ArrayNotEmpty({ message: 'Elige al menos una guía.' })
  @ArrayMaxSize(30, { message: 'Máximo 30 órdenes por tanda.' })
  @ValidateNested({ each: true })
  @Type(() => ItemLoteDto)
  ordenes!: ItemLoteDto[];
}

/** Una de las órdenes del reparto: los animales (Peso en Pie) escogidos para ella. */
export class ParteRepartoDto {
  @IsArray()
  @ArrayNotEmpty({ message: 'Cada orden debe llevar al menos un animal.' })
  @ArrayMaxSize(500)
  @IsUUID('4', { each: true, message: 'Animal inválido.' })
  pieIds!: string[];
}

/** Reparte los animales de una guía en varias órdenes, escogiendo cuáles van en cada una. */
export class RepartirGuiaDto {
  @IsString()
  @Length(1, 200, { message: 'Cliente requerido.' })
  cliente!: string;

  @IsString()
  @Length(1, 60, { message: 'Guía requerida.' })
  guia!: string;

  @IsOptional()
  @IsEnum(OrdenBeneficioStatus, { message: 'Estado inválido.' })
  status?: OrdenBeneficioStatus;

  @IsArray()
  @ArrayNotEmpty({ message: 'Arma al menos una orden.' })
  @ArrayMaxSize(30, { message: 'Máximo 30 órdenes por reparto.' })
  @ValidateNested({ each: true })
  @Type(() => ParteRepartoDto)
  ordenes!: ParteRepartoDto[];
}

export class EliminarOrdenDto {
  @IsString()
  @Length(3, 300, { message: 'Escribe el motivo (mínimo 3 letras).' })
  motivo!: string;
}

export class PlanItemDto {
  @IsUUID('4')
  id!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  ordenDia?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  corralSalida?: string | null;
}

export class PlanearDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PlanItemDto)
  ordenes!: PlanItemDto[];
}
