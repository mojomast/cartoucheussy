export type Confidence = "low" | "medium" | "high";
export type Severity = "error" | "warning" | "info";

export interface CartouchePacket {
  packetId?: string;
  title: string;
  source?: {
    objectType?: string;
    dateEstimate?: string;
    writer?: string;
    provenanceNote?: string;
    language?: string;
    conditionFlags?: string[];
  };
  documents?: SourceDocument[];
  lines?: TranscriptionLine[];
  apparatus?: ApparatusNote[];
  letterforms?: LetterformCard[];
  unresolvedQuestions?: string[];
}

export interface SourceDocument {
  id: string;
  title: string;
  writer?: string;
  images?: { id: string; uri: string; pageOrder?: number; handlingNotes?: string }[];
  lines: TranscriptionLine[];
}

export interface TranscriptionLine {
  id: string;
  n?: number | string;
  diplomatic: string;
  normalized?: string;
  confidence?: Confidence;
  anchors?: string[];
}

export interface ApparatusNote {
  id: string;
  lineId: string;
  quote?: string;
  noteType?: "uncertain" | "lacuna" | "supplied" | "expanded" | "alternate" | "commentary";
  rationale: string;
  evidenceNote?: string;
  alternatives?: string[];
  linkedLetterforms?: string[];
  unresolvedQuestion?: string;
}

export interface LetterformCard {
  id: string;
  writer?: string;
  grapheme: string;
  confidence?: Confidence;
  observations: LetterformObservation[];
  notes?: string;
}

export interface LetterformObservation {
  lineId: string;
  description: string;
  features?: string[];
  context?: string;
  snippetRef?: string;
  certainty?: Confidence;
}

export interface Finding {
  severity: Severity;
  code: string;
  message: string;
  file?: string;
  lineId?: string;
}

export interface CompiledPacket {
  fileName: string;
  packet: CartouchePacket;
  lines: TranscriptionLine[];
  findings: Finding[];
  diplomaticText: string;
  normalizedText: string;
  sameHandHints: SameHandHint[];
}

export interface SameHandHint {
  grapheme: string;
  writer: string;
  observationCount: number;
  confidence: number;
  sharedFeatures: string[];
  lineIds: string[];
}

export interface CompileResult {
  packets: CompiledPacket[];
  findings: Finding[];
  markdown: string;
  passed: boolean;
}

export function flattenLines(packet: CartouchePacket): TranscriptionLine[] {
  const top = packet.lines ?? [];
  const nested = (packet.documents ?? []).flatMap((doc) => doc.lines.map((line) => ({ ...line, id: line.id || `${doc.id}:${line.n}` })));
  return [...top, ...nested];
}

export function uncertainTokens(text: string): string[] {
  const tokens: string[] = [];
  const bracketRe = /\[([^\]]*\?[^\]]*)\]/g;
  let match: RegExpExecArray | null;
  while ((match = bracketRe.exec(text)) !== null) tokens.push(`[${match[1]}]`);
  const altRe = /\{([^{}|]+\|[^{}?]+\?)\}/g;
  while ((match = altRe.exec(text)) !== null) tokens.push(`{${match[1]}}`);
  return tokens;
}

export function lacunaTokens(text: string): string[] {
  return [...text.matchAll(/\[(?:\.{2,}|…|illegible|lost)(?:\s+\d+\s*(?:chars?|letters?|words?))?\]/gi)].map((m) => m[0]);
}

export function deriveNormalized(diplomatic: string): string {
  return diplomatic
    .replace(/\[([^\]?]+)\?\]/g, "$1")
    .replace(/\[(?:\.{2,}|…|illegible|lost)(?:[^\]]*)\]/gi, "[unreadable]")
    .replace(/<([^>]+)>/g, "$1")
    .replace(/\b([^\s{}]+)\{([^{}]+)\}/g, "$2")
    .replace(/\{([^{}|]+)\|([^{}]+)\?\}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function validatePacket(packet: CartouchePacket, fileName = "packet"): Finding[] {
  const findings: Finding[] = [];
  if (!packet.title) {
    findings.push({ severity: "error", code: "PACKET_TITLE_MISSING", message: "Packet title is required.", file: fileName });
  }
  const lines = flattenLines(packet);
  const lineIds = new Set(lines.map((line) => line.id));
  if (lines.length === 0) {
    findings.push({ severity: "error", code: "NO_LINES", message: "Packet must contain at least one transcription line.", file: fileName });
  }
  for (const line of lines) {
    if (!line.id) findings.push({ severity: "error", code: "LINE_ID_MISSING", message: "Every transcription line needs an id.", file: fileName });
    if (typeof line.diplomatic !== "string" || line.diplomatic.length === 0) {
      findings.push({ severity: "error", code: "DIPLOMATIC_MISSING", message: "Line is missing diplomatic transcription text.", file: fileName, lineId: line.id });
    }
    if (!line.normalized) {
      findings.push({ severity: "info", code: "NORMALIZED_DERIVED", message: "No normalized line supplied; Cartouche will derive one for the report.", file: fileName, lineId: line.id });
    }
  }

  const apparatus = packet.apparatus ?? [];
  const notesByLine = new Map<string, ApparatusNote[]>();
  for (const note of apparatus) {
    if (!lineIds.has(note.lineId)) {
      findings.push({ severity: "error", code: "APPARATUS_LINE_UNRESOLVED", message: `Apparatus note ${note.id} references unknown line '${note.lineId}'.`, file: fileName, lineId: note.lineId });
    }
    if (!note.rationale || note.rationale.trim().length < 8) {
      findings.push({ severity: "error", code: "APPARATUS_RATIONALE_WEAK", message: `Apparatus note ${note.id} needs a meaningful rationale.`, file: fileName, lineId: note.lineId });
    }
    notesByLine.set(note.lineId, [...(notesByLine.get(note.lineId) ?? []), note]);
  }

  for (const line of lines) {
    const uncertain = uncertainTokens(line.diplomatic);
    if (uncertain.length > 0) {
      const notes = notesByLine.get(line.id) ?? [];
      const evidenceNotes = notes.filter((note) => (note.noteType ?? "uncertain") === "uncertain" && Boolean(note.evidenceNote?.trim()));
      if (evidenceNotes.length === 0) {
        findings.push({ severity: "error", code: "UNCERTAIN_READING_NEEDS_EVIDENCE", message: `Line '${line.id}' has uncertain reading(s) ${uncertain.join(", ")} but no apparatus evidence note.`, file: fileName, lineId: line.id });
      }
      if (line.confidence === "high" && !evidenceNotes.some((note) => (note.linkedLetterforms ?? []).length > 0)) {
        findings.push({ severity: "warning", code: "HIGH_CONFIDENCE_UNCERTAIN_WITHOUT_LETTERFORM", message: `Line '${line.id}' is high confidence despite uncertainty and lacks linked same-hand letterform evidence.`, file: fileName, lineId: line.id });
      }
    }
  }

  const letterformIds = new Set((packet.letterforms ?? []).map((card) => card.id));
  for (const note of apparatus) {
    for (const id of note.linkedLetterforms ?? []) {
      if (!letterformIds.has(id)) {
        findings.push({ severity: "error", code: "LETTERFORM_UNRESOLVED", message: `Apparatus note ${note.id} links unknown letterform '${id}'.`, file: fileName, lineId: note.lineId });
      }
    }
  }
  for (const card of packet.letterforms ?? []) {
    if (!card.grapheme) findings.push({ severity: "error", code: "LETTERFORM_GRAPHEME_MISSING", message: `Letterform ${card.id} needs a grapheme.`, file: fileName });
    if (!card.observations || card.observations.length === 0) {
      findings.push({ severity: "warning", code: "LETTERFORM_NO_OBSERVATIONS", message: `Letterform ${card.id} has no observations.`, file: fileName });
    }
    for (const obs of card.observations ?? []) {
      if (!lineIds.has(obs.lineId)) {
        findings.push({ severity: "error", code: "LETTERFORM_LINE_UNRESOLVED", message: `Letterform ${card.id} observation references unknown line '${obs.lineId}'.`, file: fileName, lineId: obs.lineId });
      }
      if (!obs.description || obs.description.trim().length < 5) {
        findings.push({ severity: "warning", code: "LETTERFORM_DESCRIPTION_WEAK", message: `Letterform ${card.id} observation on '${obs.lineId}' needs a clearer description.`, file: fileName, lineId: obs.lineId });
      }
    }
  }

  return findings;
}

export function computeSameHandHints(packet: CartouchePacket): SameHandHint[] {
  const cards = packet.letterforms ?? [];
  return cards.map((card) => {
    const featureCounts = new Map<string, number>();
    const lineIds = new Set<string>();
    for (const obs of card.observations ?? []) {
      lineIds.add(obs.lineId);
      for (const feature of obs.features ?? []) featureCounts.set(feature, (featureCounts.get(feature) ?? 0) + 1);
    }
    const sharedFeatures = [...featureCounts.entries()].filter(([, count]) => count > 1).map(([feature]) => feature);
    const observationCount = card.observations?.length ?? 0;
    const base = Math.min(0.95, observationCount * 0.22 + sharedFeatures.length * 0.12 + (card.confidence === "high" ? 0.12 : card.confidence === "medium" ? 0.06 : 0));
    return {
      grapheme: card.grapheme,
      writer: card.writer ?? packet.source?.writer ?? "unknown hand",
      observationCount,
      confidence: Number(base.toFixed(2)),
      sharedFeatures,
      lineIds: [...lineIds]
    };
  }).sort((a, b) => b.confidence - a.confidence);
}

export function compilePacket(packet: CartouchePacket, fileName = "packet.json"): CompiledPacket {
  const lines = flattenLines(packet);
  const diplomaticText = lines.map((line) => `${line.n ?? line.id}. ${line.diplomatic}`).join("\n");
  const normalizedText = lines.map((line) => `${line.n ?? line.id}. ${line.normalized?.trim() || deriveNormalized(line.diplomatic)}`).join("\n");
  const findings = validatePacket(packet, fileName);
  return { fileName, packet, lines, findings, diplomaticText, normalizedText, sameHandHints: computeSameHandHints(packet) };
}

export function renderMarkdown(result: Omit<CompileResult, "markdown">): string {
  const counts = countFindings(result.findings);
  const out: string[] = [];
  out.push("# Cartouche Transcription Report", "");
  out.push(`**CI status:** ${result.passed ? "PASS" : "FAIL"}`);
  out.push(`**Findings:** ${counts.error} error(s), ${counts.warning} warning(s), ${counts.info} info item(s).`, "");
  for (const compiled of result.packets) {
    out.push(`## ${compiled.packet.title}`, "");
    out.push(`- File: \`${compiled.fileName}\``);
    if (compiled.packet.source?.writer) out.push(`- Writer/hand: ${compiled.packet.source.writer}`);
    if (compiled.packet.source?.provenanceNote) out.push(`- Provenance: ${compiled.packet.source.provenanceNote}`);
    out.push("");
    out.push("### Diplomatic transcription", "", "```text", compiled.diplomaticText || "(none)", "```", "");
    out.push("### Normalized transcription", "", "```text", compiled.normalizedText || "(none)", "```", "");
    out.push("### Apparatus", "");
    if ((compiled.packet.apparatus ?? []).length === 0) out.push("No apparatus notes supplied.");
    for (const note of compiled.packet.apparatus ?? []) {
      out.push(`- **${note.id}** (${note.lineId}${note.noteType ? `, ${note.noteType}` : ""}): ${note.rationale}`);
      if (note.evidenceNote) out.push(`  - Evidence: ${note.evidenceNote}`);
      if (note.alternatives?.length) out.push(`  - Alternatives: ${note.alternatives.join("; ")}`);
      if (note.linkedLetterforms?.length) out.push(`  - Linked letterforms: ${note.linkedLetterforms.join(", ")}`);
      if (note.unresolvedQuestion) out.push(`  - Unresolved: ${note.unresolvedQuestion}`);
    }
    out.push("", "### Letterform / same-hand confidence hints", "");
    if (compiled.sameHandHints.length === 0) out.push("No structured letterform observations supplied.");
    for (const hint of compiled.sameHandHints) {
      out.push(`- **${hint.grapheme}** (${hint.writer}): confidence ${Math.round(hint.confidence * 100)}% from ${hint.observationCount} observation(s) on ${hint.lineIds.join(", ") || "no lines"}.`);
      if (hint.sharedFeatures.length) out.push(`  - Shared features: ${hint.sharedFeatures.join(", ")}`);
    }
    const unresolved = [ ...(compiled.packet.unresolvedQuestions ?? []), ...((compiled.packet.apparatus ?? []).map((n) => n.unresolvedQuestion).filter(Boolean) as string[]) ];
    out.push("", "### Unresolved questions", "");
    if (unresolved.length === 0) out.push("No unresolved questions recorded.");
    for (const question of unresolved) out.push(`- ${question}`);
    out.push("", "### Packet findings", "");
    const packetFindings = compiled.findings;
    if (packetFindings.length === 0) out.push("No findings.");
    for (const finding of packetFindings) out.push(`- **${finding.severity.toUpperCase()} ${finding.code}**${finding.lineId ? ` (${finding.lineId})` : ""}: ${finding.message}`);
    out.push("");
  }
  return out.join("\n");
}

export function countFindings(findings: Finding[]): Record<Severity, number> {
  return findings.reduce<Record<Severity, number>>((acc, finding) => {
    acc[finding.severity] += 1;
    return acc;
  }, { error: 0, warning: 0, info: 0 });
}

export function compilePackets(packets: { fileName: string; packet: CartouchePacket }[], failOnWarnings = false): CompileResult {
  const compiled = packets.map(({ fileName, packet }) => compilePacket(packet, fileName));
  const findings = compiled.flatMap((packet) => packet.findings);
  const counts = countFindings(findings);
  const passed = counts.error === 0 && (!failOnWarnings || counts.warning === 0);
  const base = { packets: compiled, findings, passed };
  return { ...base, markdown: renderMarkdown(base) };
}
