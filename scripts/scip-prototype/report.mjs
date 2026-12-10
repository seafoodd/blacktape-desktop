import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { parseGraph } from "../check-rust-architecture.mjs";

// Only the SCIP fields needed to join source references to definitions.
// https://github.com/scip-code/scip/blob/main/scip.proto
function reader(bytes) {
  let offset = 0;
  function varint() {
    let value = 0;
    let shift = 0;
    while (offset < bytes.length && shift < 35) {
      const byte = bytes[offset++];
      value += (byte & 127) * 2 ** shift;
      if (byte < 128) return value;
      shift += 7;
    }
    throw new Error("Invalid SCIP varint");
  }

  function* fields() {
    while (offset < bytes.length) {
      const tag = varint();
      const number = Math.floor(tag / 8);
      const wire = tag % 8;
      if (!number) throw new Error("Invalid SCIP field");
      if (wire === 0) {
        yield [number, varint()];
      } else {
        const length =
          wire === 2 ? varint() : wire === 1 ? 8 : wire === 5 ? 4 : -1;
        if (length < 0 || offset + length > bytes.length)
          throw new Error("Invalid SCIP payload");
        const value = bytes.subarray(offset, offset + length);
        offset += length;
        yield [number, value];
      }
    }
  }

  function packed() {
    const values = [];
    while (offset < bytes.length) values.push(varint());
    return values;
  }

  return { fields, packed };
}

function occurrence(bytes) {
  let symbol = "";
  let roles = 0;
  let range = [];
  let typed;
  for (const [field, value] of reader(bytes).fields()) {
    if (field === 1)
      range.push(
        ...(typeof value === "number" ? [value] : reader(value).packed()),
      );
    if (field === 2) symbol = value.toString();
    if (field === 3) roles = value;
    if (field === 8 || field === 9) {
      typed = Array(field === 8 ? 3 : 4).fill(0);
      for (const [part, coordinate] of reader(value).fields())
        typed[part - 1] = coordinate;
    }
  }
  return { symbol, definition: Boolean(roles & 1), range: typed ?? range };
}

function* documents(index) {
  for (const [field, value] of reader(index).fields()) {
    if (field !== 2) continue;
    let path = "";
    const occurrences = [];
    for (const [key, item] of reader(value).fields()) {
      if (key === 1) path = item.toString().replaceAll("\\", "/");
      if (key === 2) occurrences.push(item);
    }
    yield { path, occurrences };
  }
}

function subsystem(path) {
  if (!path.startsWith("src/") || !path.endsWith(".rs")) return undefined;
  const [top] = path.slice(4).split("/");
  if (top === "main.rs") return undefined;
  if (top === "lib.rs") return "@root";
  return top.replace(/\.rs$/, "");
}

function packageKey(symbol) {
  return symbol.split(" ", 4).join(" ");
}

function add(map, key, value) {
  if (!map.has(key)) map.set(key, new Set());
  map.get(key).add(value);
}

function extract(index, project, probes) {
  const definitions = new Map();
  const definitionSites = new Map();
  const packages = new Set();
  const documentsInScope = [...documents(index)].filter(({ path }) =>
    subsystem(path),
  );
  if (documentsInScope.length === 0)
    throw new Error("No Rust library documents in SCIP index");

  for (const { path, occurrences } of documentsInScope) {
    for (const bytes of occurrences) {
      const { symbol, definition, range } = occurrence(bytes);
      if (definition && symbol && !symbol.startsWith("local ")) {
        add(definitions, symbol, path);
        add(definitionSites, symbol, `${path}:${range.join(":")}`);
        packages.add(packageKey(symbol));
      }
    }
  }

  const edges = new Map();
  const unmatched = new Map();
  const ambiguous = new Map();
  const inspected = new Map(probes.map((probe) => [probe, []]));
  let ignoredExternalOrUnmapped = 0;
  let skippedStructural = 0;
  for (const { path, occurrences } of documentsInScope) {
    const lines = readFileSync(join(project, path), "utf8").split(/\r?\n/);
    for (const bytes of occurrences) {
      const { symbol, range, definition } = occurrence(bytes);
      const loc = `${path}:${range[0] + 1}`;
      const files = [...(definitions.get(symbol) ?? [])].sort();
      inspected.get(loc)?.push({ range, symbol, definition, files });
      if (definition || !symbol || symbol.startsWith("local ")) continue;
      // A crate path anchor and an out-of-line mod declaration are structure,
      // not uses of a crate-root item or the declared child.
      if (
        symbol.endsWith(" crate/") ||
        (symbol.endsWith("/") &&
          /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:unsafe\s+)?mod\s+\w+\s*;/.test(
            lines[range[0]],
          ))
      ) {
        skippedStructural++;
        continue;
      }

      const evidence = { loc, range, symbol, files };
      if (!files.length) {
        if (packages.has(packageKey(symbol))) {
          if (!unmatched.has(symbol)) unmatched.set(symbol, evidence);
        } else {
          ignoredExternalOrUnmapped++;
        }
        continue;
      }
      const owners = [...new Set(files.map(subsystem))];
      if (owners.length !== 1) {
        if (!ambiguous.has(symbol)) ambiguous.set(symbol, evidence);
        continue;
      }
      const from = subsystem(path);
      const [to] = owners;
      if (from === to) continue;
      const key = `${from} -> ${to}`;
      if (!edges.has(key)) edges.set(key, { count: 0, examples: [] });
      const edge = edges.get(key);
      edge.count++;
      if (edge.examples.length < 3) edge.examples.push(evidence);
    }
  }

  return {
    documents: documentsInScope.length,
    definitions: definitions.size,
    edges: Object.fromEntries([...edges].sort()),
    unmatchedWorkspaceSymbols: {
      count: unmatched.size,
      examples: [...unmatched.values()].slice(0, 15),
    },
    ambiguousOwners: {
      count: ambiguous.size,
      examples: [...ambiguous.values()].slice(0, 15),
    },
    duplicateDefinitions: [...definitionSites]
      .filter(([, sites]) => sites.size > 1)
      .map(([symbol, sites]) => ({ symbol, sites: [...sites].sort() })),
    ignoredExternalOrUnmapped,
    skippedStructural,
    inspected: Object.fromEntries(inspected),
  };
}

const [indexPath, project, mode, ...probes] = process.argv.slice(2);
if (!indexPath || !project || !["production", "unit-tests"].includes(mode)) {
  throw new Error(
    "Usage: node report.mjs INDEX PROJECT production|unit-tests [src/file.rs:LINE ...]",
  );
}
const start = performance.now();
const report = extract(readFileSync(indexPath), project, probes);
const scipReadMs = Math.round(performance.now() - start);
const flags = mode === "unit-tests" ? ["--cfg-test"] : [];
const dotStart = performance.now();
const dot = execFileSync(
  "cargo",
  [
    "modules",
    "dependencies",
    "--lib",
    "--no-externs",
    "--no-sysroot",
    "--target",
    "x86_64-pc-windows-msvc",
    ...flags,
  ],
  { cwd: project, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
);
const cargoModulesMs = Math.round(performance.now() - dotStart);
// The repository parser pins the library name. Normalize the fixture's name only.
const graph = parseGraph(
  dot.replaceAll('"scip_dependency_fixture', '"blacktape_desktop_lib'),
);
const dotEdges = [...graph]
  .flatMap(([from, targets]) => [...targets].map((to) => `${from} -> ${to}`))
  .sort();
const known = new Set(dotEdges);
const scipEdges = Object.keys(report.edges);
console.log(
  JSON.stringify(
    {
      mode,
      scipReadMs,
      cargoModulesMs,
      scipOnly: scipEdges.filter((edge) => !known.has(edge)),
      cargoModulesOnly: dotEdges.filter((edge) => !(edge in report.edges)),
      shared: scipEdges.filter((edge) => known.has(edge)),
      ...report,
    },
    null,
    2,
  ),
);
