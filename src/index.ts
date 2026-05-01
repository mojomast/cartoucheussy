#!/usr/bin/env node
import { promises as fs } from "node:fs";
import path from "node:path";
import { CartouchePacket, compilePackets, countFindings } from "./cartouche.js";

interface CliOptions {
  input: string;
  output: string;
  failOnWarnings: boolean;
  quiet: boolean;
}

function usage(): string {
  return `Cartouche packet compiler\n\nUsage:\n  cartouche --input .cartouche --output CARTOUCHE-REPORT.md [--fail-on-warnings] [--quiet]\n\nOptions:\n  -i, --input <dir>          Directory containing Cartouche JSON packets (default: .cartouche)\n  -o, --output <file>        Markdown report path (default: CARTOUCHE-REPORT.md)\n      --fail-on-warnings     Return non-zero when warnings are present\n      --quiet                Suppress summary output\n  -h, --help                 Show this help\n`;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { input: ".cartouche", output: "CARTOUCHE-REPORT.md", failOnWarnings: false, quiet: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      console.log(usage());
      process.exit(0);
    }
    if (arg === "-i" || arg === "--input") options.input = argv[++i] ?? options.input;
    else if (arg.startsWith("--input=")) options.input = arg.slice("--input=".length);
    else if (arg === "-o" || arg === "--output") options.output = argv[++i] ?? options.output;
    else if (arg.startsWith("--output=")) options.output = arg.slice("--output=".length);
    else if (arg === "--fail-on-warnings") options.failOnWarnings = true;
    else if (arg === "--quiet") options.quiet = true;
    else throw new Error(`Unknown argument: ${arg}\n${usage()}`);
  }
  return options;
}

async function collectJsonFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectJsonFiles(full)));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".json")) files.push(full);
  }
  return files.sort();
}

async function readPackets(inputDir: string): Promise<{ fileName: string; packet: CartouchePacket }[]> {
  const files = await collectJsonFiles(inputDir);
  if (files.length === 0) throw new Error(`No .json Cartouche packets found in ${inputDir}`);
  const packets = [] as { fileName: string; packet: CartouchePacket }[];
  for (const file of files) {
    const raw = await fs.readFile(file, "utf8");
    try {
      packets.push({ fileName: path.relative(process.cwd(), file), packet: JSON.parse(raw) as CartouchePacket });
    } catch (error) {
      throw new Error(`Failed to parse ${file}: ${(error as Error).message}`);
    }
  }
  return packets;
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const options = parseArgs(argv);
  const input = path.resolve(options.input);
  const output = path.resolve(options.output);
  const packets = await readPackets(input);
  const result = compilePackets(packets, options.failOnWarnings);
  await fs.mkdir(path.dirname(output), { recursive: true });
  await fs.writeFile(output, result.markdown, "utf8");
  const counts = countFindings(result.findings);
  if (!options.quiet) {
    console.log(`Cartouche report written to ${output}`);
    console.log(`CI status: ${result.passed ? "PASS" : "FAIL"} (${counts.error} error(s), ${counts.warning} warning(s), ${counts.info} info item(s))`);
  }
  return result.passed ? 0 : 1;
}

main().then((code) => {
  process.exitCode = code;
}).catch((error: Error) => {
  console.error(`Cartouche failed: ${error.message}`);
  process.exitCode = 1;
});
