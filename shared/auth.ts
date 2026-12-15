// Règles d'inscription partagées entre le formulaire et le Worker.
import { z } from "zod";

export const PASSWORD_MIN = 12;

export const registerSchema = z.object({
  displayName: z.string().trim().min(2, "Indiquez votre nom.").max(80, "80 caractères maximum."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(z.email({ message: "Adresse e-mail invalide." })),
  password: z
    .string()
    .min(PASSWORD_MIN, `Le mot de passe doit contenir au moins ${PASSWORD_MIN} caractères.`)
    .max(256, "Mot de passe trop long."),
  message: z
    .string()
    .trim()
    .max(500, "500 caractères maximum.")
    .optional()
    .transform((v) => (v ? v : null)),
  /** Champ invisible : un humain le laisse vide, un robot le remplit. */
  website: z.string().max(200).optional(),
});

export type RegisterInput = z.input<typeof registerSchema>;

export const ROLES = ["admin", "editor", "reader"] as const;

export const updateUserSchema = z
  .object({
    role: z.enum(ROLES).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.role !== undefined || v.isActive !== undefined, "Rien à modifier.");

export const approveSchema = z.object({ role: z.enum(ROLES).default("editor") });
