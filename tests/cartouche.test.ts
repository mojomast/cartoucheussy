import { describe, expect, it } from "vitest";
import { compilePackets, deriveNormalized, uncertainTokens, validatePacket, type CartouchePacket } from "../src/cartouche.js";

const validPacket: CartouchePacket = {
  title: "Test letter",
  source: { writer: "A. Example" },
  lines: [
    { id: "L1", n: 1, diplomatic: "Dear [Mar?]y", normalized: "Dear Mary", confidence: "medium" },
    { id: "L2", n: 2, diplomatic: "I arrived [... 1 word] safe", confidence: "high" }
  ],
  apparatus: [
    {
      id: "N1",
      lineId: "L1",
      noteType: "uncertain",
      rationale: "The third letter is partly hidden by the fold.",
      evidenceNote: "The same-hand capital M appears on line L2 with matching left stem.",
      linkedLetterforms: ["LF-M"]
    }
  ],
  letterforms: [
    {
      id: "LF-M",
      grapheme: "M",
      writer: "A. Example",
      confidence: "high",
      observations: [
        { lineId: "L1", description: "Left stem and middle valley are visible.", features: ["left stem", "sharp valley"] },
        { lineId: "L2", description: "Same left stem and valley in a known month name.", features: ["left stem", "sharp valley"] }
      ]
    }
  ]
};

describe("Cartouche domain logic", () => {
  it("detects uncertain bracket tokens", () => {
    expect(uncertainTokens("add [t?]sp and {salt|soda?}")).toEqual(["[t?]", "{salt|soda?}"]);
  });

  it("derives normalized text without overwriting diplomatic markup", () => {
    expect(deriveNormalized("add 1 t{teaspoon} [sod?]a [...]")).toBe("add 1 teaspoon soda [unreadable]");
  });

  it("validates a complete packet", () => {
    const findings = validatePacket(validPacket, "valid.json");
    expect(findings.filter((f) => f.severity === "error")).toHaveLength(0);
  });

  it("requires evidence notes for uncertain readings", () => {
    const packet: CartouchePacket = { title: "Bad", lines: [{ id: "L1", diplomatic: "[Jo?]hn" }] };
    const findings = validatePacket(packet, "bad.json");
    expect(findings.some((f) => f.code === "UNCERTAIN_READING_NEEDS_EVIDENCE" && f.severity === "error")).toBe(true);
  });

  it("fails unresolved line references", () => {
    const packet: CartouchePacket = {
      title: "Bad refs",
      lines: [{ id: "L1", diplomatic: "plain" }],
      apparatus: [{ id: "A1", lineId: "NOPE", rationale: "This reference should not resolve." }]
    };
    const findings = validatePacket(packet, "refs.json");
    expect(findings.some((f) => f.code === "APPARATUS_LINE_UNRESOLVED")).toBe(true);
  });

  it("compiles markdown with pass/fail and same-hand hints", () => {
    const result = compilePackets([{ fileName: "valid.json", packet: validPacket }]);
    expect(result.passed).toBe(true);
    expect(result.markdown).toContain("Cartouche Transcription Report");
    expect(result.markdown).toContain("confidence 80%");
  });
});
