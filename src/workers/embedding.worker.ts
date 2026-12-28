import { pipeline, env, type FeatureExtractionPipeline } from '@huggingface/transformers';
import { MODEL_NAME, MODEL_REVISION } from '../embeddings/model';

env.allowLocalModels = false;
if (location.protocol === 'chrome-extension:') {
  // MV3 loads code only from this package. The pinned model files are data.
  env.backends.onnx.wasm!.wasmPaths = location.origin + '/ort/';
  env.backends.onnx.wasm!.numThreads = 1;
} else if (import.meta.env.PROD && import.meta.env.BASE_URL === '/') {
  // The public build ships its runtime next to the app. Weights remain opt-in data.
  env.backends.onnx.wasm!.wasmPaths = location.origin + '/ort/';
}

let embedder: FeatureExtractionPipeline | undefined;

self.onmessage = async (e: MessageEvent<{ texts: string[] }>) => {
  try {
    embedder ??= await pipeline<'feature-extraction'>('feature-extraction', MODEL_NAME, {
      revision: MODEL_REVISION, dtype: 'q8',
    });
    const output = await embedder(e.data.texts, { pooling: 'mean', normalize: true });
    self.postMessage({ vectors: output.tolist() });
  } catch {
    self.postMessage({ error: true });
  }
};
