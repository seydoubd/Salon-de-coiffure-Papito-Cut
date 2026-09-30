import { describe, expect, it } from "vitest";
import { estimateWaits, formatWait } from "@/lib/domain/queue";

describe("estimateWaits", () => {
  it("répartit la file entre les coiffeurs libres", () => {
    const waits = estimateWaits(
      [
        { id: "a", durationMinutes: 30, preferredEmployeeId: null },
        { id: "b", durationMinutes: 20, preferredEmployeeId: null },
        { id: "c", durationMinutes: 30, preferredEmployeeId: null },
      ],
      [],
      ["x", "y"],
    );
    expect(waits.get("a")).toBe(0);
    expect(waits.get("b")).toBe(0);
    expect(waits.get("c")).toBe(20);
  });

  it("tient compte de la prestation en cours et du coiffeur demandé", () => {
    const waits = estimateWaits(
      [
        { id: "a", durationMinutes: 30, preferredEmployeeId: "x" },
        { id: "b", durationMinutes: null, preferredEmployeeId: null },
      ],
      [{ employeeId: "x", remainingMinutes: 15 }],
      ["x", "y"],
    );
    expect(waits.get("a")).toBe(15);
    expect(waits.get("b")).toBe(0);
  });

  it("sans coiffeur, pas d'estimation", () => {
    expect(estimateWaits([{ id: "a", durationMinutes: 30, preferredEmployeeId: null }], [], []).size).toBe(0);
  });
});

describe("formatWait", () => {
  it("arrondit à 5 minutes", () => {
    expect(formatWait(0)).toBe("maintenant");
    expect(formatWait(12)).toBe("~15 min");
    expect(formatWait(70)).toBe("~1 h 10");
    expect(formatWait(120)).toBe("~2 h");
  });
});
