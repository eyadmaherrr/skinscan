import { createHash } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { InferenceSession, Tensor } from 'onnxruntime-node';
import { serverConfig } from '../config';

/**
 * ONNX Runtime sessions for the open-source models v5 runs. Each file is
 * checked against its SHA-256 in models/manifest.json before it is loaded,
 * once per server process.
 */

export type ModelId = 'faceDetector' | 'faceLandmarks' | 'faceSegmenter' | 'skinAge';

/** Models every scan needs (the age model is optional). */
export const REQUIRED_MODELS: readonly ModelId[] = ['faceDetector', 'faceLandmarks', 'faceSegmenter'];

type Ort = typeof import('onnxruntime-node');
type Manifest = Record<ModelId, { file: string; sha256: string }>;

const cache = globalThis as unknown as {
  __v5Ort?: Promise<Ort>;
  __v5Manifest?: Promise<Manifest>;
  __v5Sessions?: Map<ModelId, Promise<InferenceSession>>;
};

function ort(): Promise<Ort> {
  cache.__v5Ort ??= import('onnxruntime-node');
  return cache.__v5Ort;
}

function manifest(): Promise<Manifest> {
  cache.__v5Manifest ??= readFile(path.join(serverConfig.modelDir, 'manifest.json'), 'utf8').then(
    (text) => JSON.parse(text).models as Manifest,
  );
  return cache.__v5Manifest;
}

async function load(id: ModelId): Promise<InferenceSession> {
  const entry = (await manifest())[id];
  if (!entry) throw new Error(`model ${id} is not in the manifest`);
  const bytes = await readFile(path.join(serverConfig.modelDir, entry.file));
  if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) throw new Error(`model ${id} failed its checksum`);
  const { InferenceSession } = await ort();
  return InferenceSession.create(bytes, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    intraOpNumThreads: serverConfig.onnxThreads,
    interOpNumThreads: 1,
  });
}

export function session(id: ModelId): Promise<InferenceSession> {
  const sessions = (cache.__v5Sessions ??= new Map());
  let s = sessions.get(id);
  if (!s) {
    s = load(id);
    // A failed load is not cached, so a later request can retry (e.g. after a deploy finished copying files).
    s.catch(() => sessions.delete(id));
    sessions.set(id, s);
  }
  return s;
}

/** Run a single-input model; returns its outputs by name. */
export async function infer(id: ModelId, data: Float32Array, dims: readonly number[]): Promise<Record<string, Tensor>> {
  const s = await session(id);
  const { Tensor } = await ort();
  return s.run({ [s.inputNames[0]]: new Tensor('float32', data, dims) });
}

export async function modelInstalled(id: ModelId): Promise<boolean> {
  const entry = (await manifest())[id];
  if (!entry) return false;
  return access(path.join(serverConfig.modelDir, entry.file)).then(
    () => true,
    () => false,
  );
}

/** Load and verify every required model (deployment readiness check). */
export async function warmUpV5(): Promise<void> {
  await Promise.all(REQUIRED_MODELS.map((id) => session(id)));
}
