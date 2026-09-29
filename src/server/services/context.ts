import type { Executor } from "@/server/db";
import type { Role } from "@/lib/domain/constants";

/** Contexte d'exécution d'un service métier : qui agit, sur quel salon. */
export type ServiceContext = {
  db: Executor;
  salonId: string;
  userId: string;
  userName: string;
  role: Role;
  employeeId: string | null;
  timezone: string;
};

/** Erreur métier dont le message peut être affiché tel quel à l'utilisateur. */
export class DomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DomainError";
  }
}

/** Options internes (seed, tests) : date d'effet d'une opération. */
export type EffectiveAt = { at?: Date };
