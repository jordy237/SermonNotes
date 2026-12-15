import { describe, expect, it } from "vitest";
import { approveSchema, registerSchema, updateUserSchema } from "../shared/auth";

const valid = { displayName: "Ruth Kalala", email: " Ruth@Eglise.BE ", password: "grâce et vérité 2026" };

describe("inscription", () => {
  it("accepte une demande valide et normalise l'e-mail", () => {
    const r = registerSchema.parse(valid);
    expect(r.email).toBe("ruth@eglise.be");
    expect(r.message).toBeNull();
  });
  it("exige un nom, un e-mail valide et 12 caractères de mot de passe", () => {
    expect(registerSchema.safeParse({ ...valid, displayName: "R" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, email: "ruth" }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, password: "court" }).success).toBe(false);
  });
  it("limite la longueur du message", () => {
    expect(registerSchema.safeParse({ ...valid, message: "x".repeat(501) }).success).toBe(false);
  });
});

describe("gestion des utilisateurs", () => {
  it("propose le rôle éditeur par défaut à l'approbation", () => {
    expect(approveSchema.parse({}).role).toBe("editor");
    expect(approveSchema.safeParse({ role: "superadmin" }).success).toBe(false);
  });
  it("exige au moins une modification", () => {
    expect(updateUserSchema.safeParse({}).success).toBe(false);
    expect(updateUserSchema.safeParse({ role: "reader" }).success).toBe(true);
    expect(updateUserSchema.safeParse({ isActive: false }).success).toBe(true);
  });
});
