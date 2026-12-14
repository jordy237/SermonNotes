import { z } from "zod";

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(254)
    .pipe(z.email({ message: "Adresse e-mail invalide." })),
  password: z.string().min(1, "Mot de passe requis.").max(256),
});

export type LoginInput = z.infer<typeof loginSchema>;
