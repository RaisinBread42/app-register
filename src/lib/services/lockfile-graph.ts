import {DEPENDENCY_VERSION_MAX_LENGTH, INDIRECT_VIA_MAX, INDIRECT_WALK_MAX_STEPS} from '@/lib/constants';
import type {ValidationError} from './errors';
import {packageKey, type IndirectPackage} from './lockfile-tree';
import {isNpmPackageName} from './package-sources';

/**
 * [132][133] The indirect runtime packages of a lockfile that keys its packages (pnpm-lock.yaml, yarn.lock): walked
 * from the direct runtime dependencies, so nothing only dev tools need is kept, once per name and version, with the
 * direct runtime dependencies that bring each in. Each format says how to read one package's needs (`LockfileGraph`).
 */

/**
 * One package as the lockfile names it: its real name, its version, and its key in the graph (null: a local folder, not
 * followed). [157] `sourceHost`: the host it was downloaded from when that is not the npm registry (`sourceHostOf`).
 */
export type GraphPackage = {name: string; version: string; key: string | null; sourceHost?: string | null};
export type GraphDirect = GraphPackage & {isDev: boolean};

export type LockfileGraph = {
  /** Whether the graph describes the package at `key`. */
  has: (key: string) => boolean;
  /** What the package at `key` needs at run time, each resolved; `isOptional` for one that may be missing (another platform's). */
  needs: (key: string) => {target: GraphPackage; isOptional: boolean}[];
  /** The error that refuses the whole file, naming it and its format. */
  fail: (problem: string) => ValidationError;
};

const WHITESPACE_OR_CONTROL = /[\s\u0000-\u001f\u007f-\u009f]/;

/**
 * A walk stops at another direct runtime dependency: what that one needs, it brings in itself. Past
 * INDIRECT_WALK_MAX_STEPS links the packages are still read, without "brought in by"; a file whose first walk alone
 * passes it (a crafted file, such as YAML aliases) is refused whole.
 */
export function indirectFromGraph(direct: GraphDirect[], graph: LockfileGraph): IndirectPackage[] {
  const runtime = direct.filter((item) => !item.isDev && item.key !== null);
  // Only a direct runtime dependency is counted as direct: one listed only in devDependencies that a runtime package
  // needs runs in production, so it is an indirect package, as [130] reads npm's lockfile.
  const directKeys = new Set(runtime.map((item) => packageKey(item.name, item.version)));
  const stops = new Set(runtime.map((item) => item.key!));

  // First what runs at all, in one walk from every direct runtime dependency; then, within the limit, what brings each in.
  const found = new Map<string, {name: string; version: string; sourceHost: string | null; via: Set<string>}>();
  let reachSteps = 0;
  const isReached = walk(
    runtime.map((item) => item.key!),
    stops,
    graph,
    (target) => {
      const key = packageKey(target.name, target.version);
      if (!directKeys.has(key) && isRecordable(target) && !found.has(key)) {
        found.set(key, {name: target.name, version: target.version, sourceHost: target.sourceHost ?? null, via: new Set()});
      }
    },
    () => ++reachSteps <= INDIRECT_WALK_MAX_STEPS,
  );
  if (!isReached) {
    throw graph.fail('is too large to read: its packages need each other more often than a lockfile can');
  }
  let steps = 0;
  for (const item of runtime) {
    const isWithinLimit = walk([item.key!], stops, graph, (target) => found.get(packageKey(target.name, target.version))?.via.add(item.name), () => ++steps <= INDIRECT_WALK_MAX_STEPS);
    if (!isWithinLimit) {
      found.forEach((known) => known.via.clear());
      break;
    }
  }
  return [...found.values()]
    .map(({name, version, sourceHost, via}) => {
      const names = [...via].sort((a, b) => a.localeCompare(b));
      return {name, version, via: names.slice(0, INDIRECT_VIA_MAX), viaCount: names.length, sourceHost};
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/**
 * Follows the graph from `starts`, calling `visit` once for each package reached (not the starts, not past a stop).
 * A package the graph names but does not describe is refused, unless it is optional. Answers false when `canStep` stops it.
 */
function walk(starts: string[], stops: Set<string>, graph: LockfileGraph, visit: (target: GraphPackage) => void, canStep: () => boolean): boolean {
  const seen = new Set<string>(starts);
  const queue = [...starts];
  while (queue.length > 0) {
    for (const {target, isOptional} of graph.needs(queue.pop()!)) {
      if (!canStep()) {
        return false;
      }
      if (target.key === null || seen.has(target.key) || stops.has(target.key)) {
        continue;
      }
      if (!graph.has(target.key)) {
        if (isOptional) {
          continue;
        }
        throw graph.fail(`lists ${target.name}@${target.version} but does not describe it`);
      }
      seen.add(target.key);
      queue.push(target.key);
      visit(target);
    }
  }
  return true;
}

/** A name and version that can be checked and stored: an npm name, and a version with no space or control character. */
function isRecordable({name, version}: GraphPackage): boolean {
  return isNpmPackageName(name) && version !== '' && version.length <= DEPENDENCY_VERSION_MAX_LENGTH && !WHITESPACE_OR_CONTROL.test(version);
}
