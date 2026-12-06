import { GoogleGenAI, Type } from '@google/genai';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AspectRatio,
  CreationMode,
  PlannedScene,
  ReferenceImageInput,
  RenderJob,
  SourceVideoInput,
  VideoResolution,
} from '../types/studio.ts';
import { buildDurationPlan } from '../types/studio.ts';

export const VIDEO_STORAGE_DIR = path.join(os.tmpdir(), 'cineforge-videos');
if (!fs.existsSync(VIDEO_STORAGE_DIR)) {
  fs.mkdirSync(VIDEO_STORAGE_DIR, { recursive: true });
}

export function createGeminiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function parseUpstreamError(err: unknown): {
  message: string;
  requiresPaidKey: boolean;
  status: number;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  const isMissingKey =
    !process.env.GEMINI_API_KEY ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid');

  const isQuotaOrBilling =
    lower.includes('resource_exhausted') ||
    lower.includes('permission_denied') ||
    lower.includes('billing') ||
    lower.includes('paid') ||
    lower.includes('429') ||
    lower.includes('403');

  if (isMissingKey) {
    return {
      status: 400,
      requiresPaidKey: true,
      message:
        'Chave GEMINI_API_KEY ausente ou inválida. Configure sua chave de API em Settings > Secrets.',
    };
  }

  if (isQuotaOrBilling) {
    return {
      status: 403,
      requiresPaidKey: true,
      message:
        'O modelo de geração de vídeo (gemini-omni-1.2-flash) requer uma chave de API com faturamento ativo em Settings > Secrets.',
    };
  }

  return {
    status: 500,
    requiresPaidKey: false,
    message: raw,
  };
}

export async function generateStoryboardPlan(params: {
  prompt: string;
  durationSeconds: number;
  style: string;
  cameraMotion: string;
}): Promise<PlannedScene[]> {
  const segments = buildDurationPlan(params.durationSeconds);
  const ai = createGeminiClient();

  const scheduleSummary = segments
    .map(
      (s) =>
        `Segmento ${s.index + 1} (${s.startTime}s a ${s.endTime}s, duração ${s.duration}s, tipo ${
          s.mode === 'base' ? 'nova sequência' : 'extensão contínua'
        })`,
    )
    .join('\n');

  const systemInstruction = [
    'Você é um diretor de fotografia e supervisor de storyboard cinematográfico.',
    'Divida o conceito do usuário exatamente nos segmentos fornecidos, mantendo continuidade visual absoluta de personagens, cenário, paleta e iluminação.',
    'Respeite integralmente o tema criativo solicitado pelo usuário, traduzindo a descrição visual de cada segmento em inglês técnico cinematográfico para máxima fidelidade no modelo de vídeo, e mantendo título e notas de câmera em português.',
  ].join(' ');

  const userPrompt = [
    `Conceito principal: ${params.prompt}`,
    `Estilo visual: ${params.style}`,
    `Movimento de câmera preferido: ${params.cameraMotion}`,
    `Duração total solicitada: ${params.durationSeconds} segundos`,
    `Plano técnico obrigatório (${segments.length} segmentos):`,
    scheduleSummary,
  ].join('\n\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: userPrompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: {
              type: Type.STRING,
              description: 'Título curto da cena em português (máx 6 palavras).',
            },
            prompt: {
              type: Type.STRING,
              description:
                'Prompt visual detalhado em inglês descrevendo ação, enquadramento, iluminação e continuidade.',
            },
            cameraNotes: {
              type: Type.STRING,
              description: 'Nota técnica curta em português (lente, movimento, luz).',
            },
          },
          required: ['title', 'prompt', 'cameraNotes'],
        },
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '[]').trim()) as Array<{
    title?: string;
    prompt?: string;
    cameraNotes?: string;
  }>;

  return segments.map((seg, i) => {
    const item = parsed[i];
    const fallbackPrompt =
      seg.mode === 'extend'
        ? `Continue the previous scene seamlessly: ${params.prompt}. Visual style: ${params.style}. Camera: ${params.cameraMotion}.`
        : `${params.prompt}. Visual style: ${params.style}. Camera movement: ${params.cameraMotion}.`;

    return {
      id: `scene-${seg.index + 1}-${Date.now()}`,
      index: seg.index,
      sequenceIndex: seg.sequenceIndex,
      mode: seg.mode,
      duration: seg.duration,
      startTime: seg.startTime,
      endTime: seg.endTime,
      title: item?.title || `Cena ${seg.index + 1}`,
      prompt: item?.prompt || fallbackPrompt,
      cameraNotes: item?.cameraNotes || `${params.cameraMotion} · ${params.style}`,
      status: 'pending',
    };
  });
}

async function extractVideoBuffer(interaction: any): Promise<Buffer> {
  const videoPart = interaction?.output_video;
  if (videoPart?.data) {
    return Buffer.from(videoPart.data, 'base64');
  }

  if (Array.isArray(interaction?.steps)) {
    for (const step of interaction.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        const found = step.content.find((c: any) => c?.type === 'video');
        if (found?.data) {
          return Buffer.from(found.data, 'base64');
        }
        if (found?.uri) {
          const resp = await fetch(found.uri, {
            headers: {
              'x-goog-api-key': process.env.GEMINI_API_KEY || '',
            },
          });
          if (!resp.ok) {
            throw new Error(`Falha ao baixar vídeo gerado (${resp.status}).`);
          }
          const arr = await resp.arrayBuffer();
          return Buffer.from(arr);
        }
      }
    }
  }

  if (videoPart?.uri) {
    const resp = await fetch(videoPart.uri, {
      headers: {
        'x-goog-api-key': process.env.GEMINI_API_KEY || '',
      },
    });
    if (!resp.ok) {
      throw new Error(`Falha ao baixar vídeo gerado (${resp.status}).`);
    }
    const arr = await resp.arrayBuffer();
    return Buffer.from(arr);
  }

  throw new Error('O modelo concluiu a interação, mas não retornou arquivo de vídeo.');
}

async function uploadSourceVideoIfNeeded(
  ai: GoogleGenAI,
  sourceVideo: SourceVideoInput,
): Promise<string> {
  const tmpFile = path.join(
    VIDEO_STORAGE_DIR,
    `upload-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp4`,
  );
  fs.writeFileSync(tmpFile, Buffer.from(sourceVideo.data, 'base64'));

  try {
    let uploaded = await ai.files.upload({
      file: tmpFile,
      config: { mimeType: sourceVideo.mimeType || 'video/mp4' },
    });

    while (uploaded.state === 'PROCESSING') {
      await new Promise((r) => setTimeout(r, 4000));
      uploaded = await ai.files.get({ name: uploaded.name || '' });
    }

    if (uploaded.state === 'FAILED' || !uploaded.uri) {
      throw new Error('Falha ao processar o vídeo enviado para extensão.');
    }

    return uploaded.uri;
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile);
    }
  }
}

export async function renderSingleScene(params: {
  jobId: string;
  scene: PlannedScene;
  mode: CreationMode;
  aspectRatio: AspectRatio;
  resolution: VideoResolution;
  previousInteractionId?: string;
  referenceImages?: ReferenceImageInput[];
  sourceVideo?: SourceVideoInput;
}): Promise<{ videoUrl: string; interactionId: string }> {
  const ai = createGeminiClient();
  const { scene, mode, aspectRatio, resolution, previousInteractionId } = params;

  let interaction: any;

  if (scene.mode === 'extend' && previousInteractionId) {
    interaction = await ai.interactions.create(
      {
        model: 'gemini-omni-1.2-flash',
        previous_interaction_id: previousInteractionId,
        input: scene.prompt,
        background: false,
        store: true,
        stream: false,
        response_format: {
          type: 'video',
          duration: `${Math.min(10, Math.max(3, scene.duration))}s`,
        },
      } as any,
      { timeout: 300000 },
    );
  } else if (scene.index === 0 && mode === 'extend-video' && params.sourceVideo) {
    const fileUri = await uploadSourceVideoIfNeeded(ai, params.sourceVideo);
    const inputParts: any[] = [{ type: 'video', uri: fileUri }];
    if (params.referenceImages?.length) {
      for (const img of params.referenceImages.slice(0, 6)) {
        inputParts.push({
          type: 'image',
          mime_type: img.mimeType,
          data: img.data,
        });
      }
    }
    inputParts.push({ type: 'text', text: scene.prompt });

    interaction = await ai.interactions.create(
      {
        model: 'gemini-omni-1.2-flash',
        input: inputParts,
        background: false,
        store: true,
        stream: false,
        response_format: {
          type: 'video',
          aspect_ratio: aspectRatio,
          duration: `${Math.min(10, Math.max(3, scene.duration))}s`,
          resolution,
        },
      } as any,
      { timeout: 300000 },
    );
  } else {
    const inputParts: any[] = [];
    if (params.referenceImages?.length) {
      for (const img of params.referenceImages.slice(0, 6)) {
        inputParts.push({
          type: 'image',
          mime_type: img.mimeType,
          data: img.data,
        });
      }
      inputParts.push({ type: 'text', text: scene.prompt });
    }

    interaction = await ai.interactions.create(
      {
        model: 'gemini-omni-1.2-flash',
        input: inputParts.length > 0 ? inputParts : scene.prompt,
        background: false,
        store: true,
        stream: false,
        response_format: {
          type: 'video',
          aspect_ratio: aspectRatio,
          duration: `${Math.min(15, Math.max(3, scene.duration))}s`,
          resolution,
        },
      } as any,
      { timeout: 300000 },
    );
  }

  const videoBuffer = await extractVideoBuffer(interaction);
  const filename = `${params.jobId}-${scene.id}.mp4`;
  const filePath = path.join(VIDEO_STORAGE_DIR, filename);
  fs.writeFileSync(filePath, videoBuffer);

  return {
    videoUrl: `/api/videos/${filename}`,
    interactionId: interaction.id || '',
  };
}

export async function runRenderJobPipeline(
  job: RenderJob,
  extras: {
    referenceImages?: ReferenceImageInput[];
    sourceVideo?: SourceVideoInput;
  },
): Promise<void> {
  job.status = 'running';
  const sequenceInteractionMap = new Map<number, string>();

  for (let i = 0; i < job.scenes.length; i++) {
    if ((job.status as string) === 'cancelled') {
      break;
    }

    const scene = job.scenes[i];
    job.activeSceneIndex = i;
    scene.status = 'generating';
    scene.error = undefined;

    try {
      const prevId =
        scene.mode === 'extend' ? sequenceInteractionMap.get(scene.sequenceIndex) : undefined;

      const result = await renderSingleScene({
        jobId: job.id,
        scene,
        mode: job.mode,
        aspectRatio: job.aspectRatio,
        resolution: job.resolution,
        previousInteractionId: prevId,
        referenceImages: extras.referenceImages,
        sourceVideo: extras.sourceVideo,
      });

      scene.videoUrl = result.videoUrl;
      scene.interactionId = result.interactionId;
      scene.status = 'completed';
      if (result.interactionId) {
        sequenceInteractionMap.set(scene.sequenceIndex, result.interactionId);
      }
    } catch (err) {
      const parsed = parseUpstreamError(err);
      scene.status = 'failed';
      scene.error = parsed.message;
      scene.requiresPaidKey = parsed.requiresPaidKey;
      job.status = 'failed';
      job.error = parsed.message;
      job.requiresPaidKey = parsed.requiresPaidKey;
      return;
    }
  }

  if ((job.status as string) !== 'cancelled') {
    job.status = 'completed';
  }
}
