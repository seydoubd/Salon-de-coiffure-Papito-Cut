import { describe, expect, it } from "vitest";
import { whatsappHref } from "@/components/loyalty/whatsapp";

describe("lien WhatsApp", () => {
  it("complète un numéro sénégalais et retire le préfixe 00", () => {
    for (const phone of ["77 123 45 67", "+221 77 123 45 67", "00221 77 123 45 67", "00 77 123 45 67"]) {
      expect(whatsappHref(phone, "a b")).toBe("https://wa.me/221771234567?text=a%20b");
    }
    expect(whatsappHref("0033 6 12 34 56 78", "x")).toBe("https://wa.me/33612345678?text=x");
  });
});
