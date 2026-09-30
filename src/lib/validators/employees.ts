import { z } from "zod";
import { COMPENSATION_TYPES } from "@/lib/domain/constants";
import { money, optionalYmd, percent, phone, requiredText } from "./common";

export const employeeSchema = z.object({
  firstName: requiredText("Prénom", 60),
  lastName: z.string().trim().max(60).default(""),
  phone,
  jobTitle: requiredText("Poste", 60),
  status: z.enum(["ACTIVE", "INACTIVE"]),
  hireDate: optionalYmd,
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .default("#B4694A"),
  compensationType: z.enum(COMPENSATION_TYPES),
  fixedSalary: money.default(0),
  commissionPercent: percent.default(0),
});
export type EmployeeInput = z.input<typeof employeeSchema>;
