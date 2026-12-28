import { pipeline, env, type FeatureExtractionPipeline } from '@huggingface/transformers';
import { MODEL_NAME, MODEL_REVISION } from '../embeddings/model';

env.allowLocalModels = false;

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
