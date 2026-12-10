import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const crate = 'blacktape_desktop_lib';
const root = '@root';
const target = 'x86_64-pc-windows-msvc';
const toolchain = '1.100.1';
const extractorVersion = '0.28.0';
const baselinePath = 'docs/architecture/rust-dependency-baseline.json';
const modes = ['production', 'unit-tests'];
const identifier = String.raw`(?:r#)?[\p{ID_Start}_][\p{ID_Continue}]*`;
const owner = `(?:${identifier}|${root})`;
const moduleName = new RegExp(`^${identifier}$`, 'u');
const violation = new RegExp(`^(?:${modes.join('|')}) (?:cycle|forbidden): ${owner} -> ${owner}$`, 'u');
const quoted = String.raw`"(?:[^"\\]|\\.)*"`;
const nodePattern = new RegExp(`^"([^"\\\\]+)" \\[label=${quoted}, fillcolor="#[0-9a-fA-F]{6}"\\]; // "([^"]+)" node$`);
const edgePattern = /^"([^"\\]+)" -> "([^"\\]+)" \[label="(uses|owns)", color="#[0-9a-fA-F]{6}", style="(?:solid|dashed)"\] \[constraint=(true|false)\]; \/\/ "\3" edge$/;

// Parse the pinned cargo-modules printer format, failing on unrecognized statements.
export function parseGraph(dot) {
  const lines = dot.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('//'));
  if (lines.shift() !== 'digraph {' || lines.pop() !== '}') throw new Error('Incomplete dependency graph');
  for (const block of ['graph', 'node', 'edge']) {
    if (lines.shift() !== `${block} [` || (block === 'graph' && lines[0] !== `label="${crate}",`)) {
      throw new Error(`Invalid ${block} header in dependency graph`);
    }
    while (/^\w+=(?:[^"\[\]{},;]+|"[^"\r\n]*"),$/.test(lines[0] ?? '')) lines.shift();
    if (lines.shift() !== '];') throw new Error(`Unterminated ${block} header in dependency graph`);
  }

  const nodes = new Map();
  const edges = [];
  for (const line of lines) {
    const declaration = nodePattern.exec(line);
    const edge = edgePattern.exec(line);
    if (declaration && edges.length === 0) {
      const [, id, kind] = declaration;
      if (!nodes.has(id)) nodes.set(id, new Set());
      nodes.get(id).add(kind);
    } else if (edge && (edge[3] === 'owns') === (edge[4] === 'true')) {
      edges.push(edge.slice(1, 4));
    } else {
      throw new Error(`Unsupported dependency graph statement: ${line}`);
    }
  }

  const modules = new Set();
  for (const [id, kinds] of nodes) {
    const [prefix, name, nested] = id.split('::');
    if (prefix !== crate) throw new Error(`Unexpected graph node: ${id}`);
    if (name && !nested && kinds.has('mod')) {
      if (kinds.size > 1 || !moduleName.test(name)) {
        throw new Error(`Ambiguous top-level module: ${id}`);
      }
      modules.add(name);
    }
  }
  const rootModules = new Set(edges.filter(([from, , kind]) => from === crate && kind === 'owns').map(([, to]) => to));
  if (!nodes.get(crate)?.has('crate') || modules.size === 0 ||
      [...modules].some((name) => !rootModules.has(`${crate}::${name}`)) ||
      !edges.some(([, , kind]) => kind === 'uses')) {
    throw new Error('Missing crate, top-level modules, or uses edges in dependency graph');
  }

  function subsystem(id) {
    if (!nodes.has(id)) throw new Error(`Undeclared dependency endpoint: ${id}`);
    const [, name, nested] = id.split('::');
    if (modules.has(name)) return name;
    if (nested) throw new Error(`Cannot assign dependency endpoint to a subsystem: ${id}`);
    return root;
  }

  const dependencies = new Map([root, ...modules].map((name) => [name, new Set()]));
  for (const [source, destination, kind] of edges) {
    const from = subsystem(source);
    const to = subsystem(destination);
    if (kind === 'uses' && from !== to) dependencies.get(from).add(to);
  }
  return dependencies;
}

function forbidden(from, to) {
  return from === 'types' || from === 'infra' ||
    (from === 'search' && to === 'library_index') ||
    (from === 'platforms' && to === 'search') ||
    (from === 'audio' && to === 'discord_presence');
}

export function findViolations(dependencies, mode) {
  function reachableFrom(start) {
    // Keep composition outside the subsystem cycle check.
    const visited = new Set([root]);
    const pending = [start];
    while (pending.length > 0) {
      const next = pending.pop();
      if (visited.has(next)) continue;
      visited.add(next);
      pending.push(...dependencies.get(next));
    }
    return visited;
  }

  const reachable = new Map([...dependencies.keys()].map((name) => [name, reachableFrom(name)]));
  const violations = [];
  for (const [from, targets] of dependencies) {
    for (const to of targets) {
      if (forbidden(from, to)) violations.push(`${mode} forbidden: ${from} -> ${to}`);
      // An edge is inside a strongly connected component iff its destination can reach its source.
      if (from !== root && to !== root && reachable.get(to).has(from)) {
        violations.push(`${mode} cycle: ${from} -> ${to}`);
      }
    }
  }
  return violations.sort();
}

export function checkBaseline(actual, baseline, base = baseline) {
  for (const entries of [baseline, base]) {
    if (!Array.isArray(entries) || entries.some((entry, index) =>
      typeof entry !== 'string' || !violation.test(entry) || (index > 0 && entries[index - 1] >= entry))) {
      throw new Error('Expected a sorted array of unique, valid dependency exceptions');
    }
  }
  const recorded = new Set(baseline);
  const present = new Set(actual);
  const approved = new Set(base);
  return [
    ...actual.filter((entry) => !recorded.has(entry)).map((entry) => `New violation: ${entry}`),
    ...baseline.filter((entry) => !present.has(entry)).map((entry) => `Remove resolved exception: ${entry}`),
    ...baseline.filter((entry) => !approved.has(entry)).map((entry) => `Exception absent from base branch: ${entry}`),
  ];
}

function cargoModules(...args) {
  return execFileSync('cargo', ['modules', ...args], {
    cwd: 'src-tauri', encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

function main(args) {
  const [option, basePath] = args;
  if (args.length && !(args.length === 1 && option === '--print-violations') &&
      !(args.length === 2 && option === '--base-baseline')) {
    throw new Error('Usage: node scripts/check-rust-architecture.mjs [--print-violations | --base-baseline PATH]');
  }
  const cargoVersion = execFileSync('cargo', ['--version'], { cwd: 'src-tauri', encoding: 'utf8' });
  if (!cargoVersion.startsWith(`cargo ${toolchain} `)) {
    throw new Error(`Select Rust ${toolchain} to check Rust architecture`);
  }
  if (cargoModules('--version').trim() !== `cargo-modules ${extractorVersion}`) {
    throw new Error(`Install cargo-modules ${extractorVersion} to check Rust architecture`);
  }
  const actual = modes.flatMap((mode) => {
    const flags = mode === 'unit-tests' ? ['--cfg-test'] : [];
    const graph = cargoModules('dependencies', '--lib', '--no-externs', '--no-sysroot', '--target', target, ...flags);
    return findViolations(parseGraph(graph), mode);
  }).sort();

  if (option === '--print-violations') {
    console.log(JSON.stringify(actual, null, 2));
    return;
  }

  const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const base = basePath ? JSON.parse(readFileSync(basePath, 'utf8')) : baseline;
  const errors = checkBaseline(actual, baseline, base);
  if (errors.length) throw new Error(errors.join('\n'));
  console.log(`Rust architecture passed for ${target} (${actual.length} legacy exceptions).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
