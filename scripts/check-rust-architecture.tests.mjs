import assert from 'node:assert/strict';
import test from 'node:test';
import { checkBaseline, findViolations, parseGraph } from './check-rust-architecture.mjs';

const crate = 'blacktape_desktop_lib';
const node = (path, kind = 'mod') => `"${path}" [label="${kind}|${path}", fillcolor="#000000"]; // "${kind}" node`;
const edge = (from, to, kind = 'uses') => {
  const owns = kind === 'owns';
  return `"${from}" -> "${to}" [label="${kind}", color="#000000", style="${owns ? 'solid' : 'dashed'}"] [constraint=${owns}]; // "${kind}" edge`;
};
const graph = [
  'digraph {', 'graph [', `label="${crate}",`, '];', 'node [', '];', 'edge [', '];',
  node(crate, 'crate'), node(`${crate}::audio`), node(`${crate}::audio::play`, 'fn'),
  node(`${crate}::search`), node(`${crate}::types`), node(`${crate}::AppState`, 'struct'),
  edge(crate, `${crate}::audio`, 'owns'), edge(crate, `${crate}::search`, 'owns'),
  edge(crate, `${crate}::types`, 'owns'), edge(crate, `${crate}::AppState`, 'owns'),
  edge(`${crate}::audio`, `${crate}::audio::play`, 'uses'),
  edge(`${crate}::audio::play`, `${crate}::search`), edge(`${crate}::audio`, `${crate}::search`),
  edge(`${crate}::search`, `${crate}::AppState`), edge(`${crate}::AppState`, `${crate}::audio`),
  edge(`${crate}::types`, `${crate}::AppState`), '}',
].join('\r\n');

test('parses symbol edges, collapses duplicates and keeps root composition separate', () => {
  const dependencies = parseGraph(graph);
  assert.deepEqual([...dependencies.get('audio')], ['search']);
  assert.deepEqual([...dependencies.get('@root')], ['audio']);
  assert.deepEqual(findViolations(dependencies, 'production'), ['production forbidden: types -> @root']);
});

test('rejects truncated graphs, missing endpoints and unsupported statements', () => {
  assert.throws(() => parseGraph(graph.slice(0, -1)), /Incomplete/);
  assert.throws(() => parseGraph(graph.replace('::AppState" ->', '::Unknown" ->')), /Undeclared/);
  assert.throws(() => parseGraph(graph.replace('[constraint=false]', '[unknown=false]')), /Unsupported/);
});

test('rejects a crate-root symbol that shares a graph ID with a subsystem', () => {
  const ambiguous = graph.replace(node(`${crate}::audio`),
    `${node(`${crate}::audio`)}\r\n${node(`${crate}::audio`, 'fn')}`);
  assert.throws(() => parseGraph(ambiguous), /Ambiguous top-level module/);
});

test('reports every edge in an expanded cycle, including an existing acyclic edge', () => {
  const dependencies = new Map([
    ['audio', new Set(['search'])],
    ['search', new Set(['audio', 'platforms'])],
    ['platforms', new Set(['audio'])],
  ]);
  assert.deepEqual(findViolations(dependencies, 'production'), [
    'production cycle: audio -> search',
    'production cycle: platforms -> audio',
    'production cycle: search -> audio',
    'production cycle: search -> platforms',
  ]);
});

test('rejects a new bridge that merges two existing cyclic groups', () => {
  const dependencies = new Map([
    ['a', new Set(['b'])], ['b', new Set(['a', 'c'])],
    ['c', new Set(['d'])], ['d', new Set(['c'])],
  ]);
  const baseline = findViolations(dependencies, 'production');
  dependencies.get('d').add('a');
  assert.deepEqual(checkBaseline(findViolations(dependencies, 'production'), baseline), [
    'New violation: production cycle: b -> c',
    'New violation: production cycle: d -> a',
  ]);
});

test('checks forbidden directions independently of cycle membership', () => {
  const dependencies = new Map([
    ['audio', new Set(['discord_presence'])], ['discord_presence', new Set()],
    ['infra', new Set(['types'])], ['types', new Set()],
    ['platforms', new Set(['search'])], ['search', new Set(['library_index'])], ['library_index', new Set()],
  ]);
  assert.deepEqual(findViolations(dependencies, 'unit-tests'), [
    'unit-tests forbidden: audio -> discord_presence',
    'unit-tests forbidden: infra -> types',
    'unit-tests forbidden: platforms -> search',
    'unit-tests forbidden: search -> library_index',
  ]);
});

test('allows a removal only when its exception is retired, and rejects restoration even if rebaselined', () => {
  const legacy = 'production cycle: audio -> search';
  const testOnly = 'unit-tests cycle: audio -> search';
  assert.deepEqual(checkBaseline([testOnly], [testOnly], [legacy, testOnly]), []);
  assert.deepEqual(checkBaseline([testOnly], [legacy, testOnly]), [`Remove resolved exception: ${legacy}`]);
  assert.deepEqual(checkBaseline([legacy, testOnly], [testOnly]), [`New violation: ${legacy}`]);
  assert.deepEqual(checkBaseline([legacy, testOnly], [legacy, testOnly], [testOnly]), [
    `Exception absent from base branch: ${legacy}`,
  ]);
  assert.throws(() => checkBaseline([], [legacy, legacy]), /sorted array of unique/);
  assert.throws(() => checkBaseline([], ['anything']), /valid dependency exceptions/);
});
