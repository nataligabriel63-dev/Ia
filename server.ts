import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import JSZip from 'jszip';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  generateStoryboardPlan,
  parseUpstreamError,
  renderSingleScene,
  runRenderJobPipeline,
  VIDEO_STORAGE_DIR,
} from './src/server/videoService.ts';
import type {
  AspectRatio,
  CreationMode,
  PlannedScene,
  ReferenceImageInput,
  RenderJob,
  SourceVideoInput,
  VideoResolution,
} from './src/types/studio.ts';
import { buildDurationPlan } from './src/types/studio.ts';

const PORT = Number(process.env.PORT) || 3000;
const ROOT_DIR = process.cwd();
const jobsStore = new Map<string, RenderJob>();
const jobExtrasStore = new Map<
  string,
  { referenceImages?: ReferenceImageInput[]; sourceVideo?: SourceVideoInput }
>();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasApiKey: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.get('/api/apk/download', async (_req, res) => {
    try {
      const zip = new JSZip();
      const apkDir = path.join(ROOT_DIR, 'APK');
      const addFolderRecursive = (dirPath: string, zipFolder: JSZip) => {
        if (!fs.existsSync(dirPath)) return;
        for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
          const fullPath = path.join(dirPath, entry.name);
          if (entry.isDirectory()) {
            const sub = zipFolder.folder(entry.name);
            if (sub) addFolderRecursive(fullPath, sub);
          } else {
            zipFolder.file(entry.name, fs.readFileSync(fullPath));
          }
        }
      };

      const rootFolder = zip.folder('APK');
      if (rootFolder) {
        addFolderRecursive(apkDir, rootFolder);
      }

      const publicIcons = ['pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'];
      const assetsFolder = zip.folder('APK/icons');
      if (assetsFolder) {
        for (const iconName of publicIcons) {
          const iconPath = path.join(ROOT_DIR, 'public', iconName);
          if (fs.existsSync(iconPath)) {
            assetsFolder.file(iconName, fs.readFileSync(iconPath));
          }
        }
      }

      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="CineForge-Studio-APK-Kit.zip"');
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao empacotar a pasta APK.',
      });
    }
  });

  app.post('/api/storyboard/plan', async (req, res) => {
    try {
      const { prompt, durationSeconds, style, cameraMotion } = req.body as {
        prompt?: string;
        durationSeconds?: number;
        style?: string;
        cameraMotion?: string;
      };

      if (!prompt || !prompt.trim()) {
        return res.status(400).json({ error: 'Descreva a ideia do vídeo antes de gerar o roteiro.' });
      }

      const duration = Math.max(3, Math.round(Number(durationSeconds) || 10));
      const scenes = await generateStoryboardPlan({
        prompt: prompt.trim(),
        durationSeconds: duration,
        style: style || 'Cinema fotorrealista 35mm',
        cameraMotion: cameraMotion || 'Travelling suave',
      });

      return res.json({ scenes });
    } catch (err) {
      const parsed = parseUpstreamError(err);
      return res.status(parsed.status).json({
        error: parsed.message,
        requiresPaidKey: parsed.requiresPaidKey,
      });
    }
  });

  app.post('/api/jobs/render', async (req, res) => {
    try {
      const {
        mode,
        prompt,
        style,
        cameraMotion,
        aspectRatio,
        resolution,
        durationSeconds,
        scenes,
        referenceImages,
        sourceVideo,
      } = req.body as {
        mode?: CreationMode;
        prompt?: string;
        style?: string;
        cameraMotion?: string;
        aspectRatio?: AspectRatio;
        resolution?: VideoResolution;
        durationSeconds?: number;
        scenes?: PlannedScene[];
        referenceImages?: ReferenceImageInput[];
        sourceVideo?: SourceVideoInput;
      };

      if (!prompt?.trim() && (!scenes || scenes.length === 0)) {
        return res.status(400).json({ error: 'Informe um prompt para iniciar a renderização.' });
      }

      const targetDuration = Math.max(3, Math.round(Number(durationSeconds) || 10));
      const chosenStyle = style || 'Cinema fotorrealista 35mm';
      const chosenCamera = cameraMotion || 'Travelling suave';

      let finalScenes: PlannedScene[];
      if (scenes && scenes.length > 0) {
        finalScenes = scenes.map((s, idx) => ({
          ...s,
          index: idx,
          status: 'pending',
          videoUrl: undefined,
          error: undefined,
        }));
      } else {
        const specs = buildDurationPlan(targetDuration);
        finalScenes = specs.map((spec) => ({
          id: `scene-${spec.index + 1}-${Date.now()}`,
          index: spec.index,
          sequenceIndex: spec.sequenceIndex,
          mode: spec.mode,
          duration: spec.duration,
          startTime: spec.startTime,
          endTime: spec.endTime,
          title: `Cena ${spec.index + 1}`,
          prompt:
            spec.mode === 'extend'
              ? `Continue seamlessly from the previous shot: ${prompt?.trim()}. Visual style: ${chosenStyle}. Camera: ${chosenCamera}.`
              : `${prompt?.trim()}. Visual style: ${chosenStyle}. Camera: ${chosenCamera}.`,
          cameraNotes: `${chosenCamera} · ${chosenStyle}`,
          status: 'pending',
        }));
      }

      const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const job: RenderJob = {
        id: jobId,
        createdAt: new Date().toISOString(),
        status: 'queued',
        mode: mode || 'text-to-video',
        masterPrompt: prompt?.trim() || finalScenes[0]?.prompt || '',
        style: chosenStyle,
        cameraMotion: chosenCamera,
        aspectRatio: aspectRatio || '16:9',
        resolution: resolution || '720p',
        requestedDuration: finalScenes.reduce((acc, s) => acc + s.duration, 0),
        scenes: finalScenes,
        activeSceneIndex: 0,
      };

      jobsStore.set(jobId, job);
      jobExtrasStore.set(jobId, { referenceImages, sourceVideo });

      void runRenderJobPipeline(job, { referenceImages, sourceVideo });

      return res.status(201).json({ job });
    } catch (err) {
      const parsed = parseUpstreamError(err);
      return res.status(parsed.status).json({
        error: parsed.message,
        requiresPaidKey: parsed.requiresPaidKey,
      });
    }
  });

  app.get('/api/jobs/:jobId', (req, res) => {
    const job = jobsStore.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'Projeto de renderização não encontrado.' });
    }
    return res.json({ job });
  });

  app.post('/api/jobs/:jobId/cancel', (req, res) => {
    const job = jobsStore.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'Projeto não encontrado.' });
    }
    job.status = 'cancelled';
    return res.json({ job });
  });

  app.post('/api/jobs/:jobId/regenerate/:sceneId', async (req, res) => {
    const job = jobsStore.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'Projeto não encontrado.' });
    }
    const idx = job.scenes.findIndex((s) => s.id === req.params.sceneId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Cena não encontrada.' });
    }

    const { customPrompt } = req.body as { customPrompt?: string };
    const scene = job.scenes[idx];
    if (customPrompt?.trim()) {
      scene.prompt = customPrompt.trim();
    }
    scene.status = 'generating';
    scene.error = undefined;

    try {
      const prevScene = idx > 0 ? job.scenes[idx - 1] : undefined;
      const prevId =
        scene.mode === 'extend' && prevScene?.sequenceIndex === scene.sequenceIndex
          ? prevScene.interactionId
          : undefined;

      const extras = jobExtrasStore.get(job.id) || {};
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
      return res.json({ job });
    } catch (err) {
      const parsed = parseUpstreamError(err);
      scene.status = 'failed';
      scene.error = parsed.message;
      scene.requiresPaidKey = parsed.requiresPaidKey;
      return res.status(parsed.status).json({
        error: parsed.message,
        requiresPaidKey: parsed.requiresPaidKey,
        job,
      });
    }
  });

  app.post('/api/jobs/:jobId/extend', async (req, res) => {
    const job = jobsStore.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'Projeto não encontrado.' });
    }
    const { prompt, extraSeconds } = req.body as { prompt?: string; extraSeconds?: number };
    const duration = Math.min(10, Math.max(3, Math.round(Number(extraSeconds) || 5)));
    const lastScene = job.scenes[job.scenes.length - 1];
    const startTime = lastScene ? lastScene.endTime : 0;

    const newScene: PlannedScene = {
      id: `scene-${job.scenes.length + 1}-${Date.now()}`,
      index: job.scenes.length,
      sequenceIndex: lastScene ? lastScene.sequenceIndex : 0,
      mode: lastScene?.interactionId ? 'extend' : 'base',
      duration,
      startTime,
      endTime: startTime + duration,
      title: `Extensão +${duration}s`,
      prompt:
        prompt?.trim() ||
        `Continue the scene naturally with fluid motion: ${job.masterPrompt}`,
      cameraNotes: `${job.cameraMotion} · Extensão`,
      status: 'generating',
    };

    job.scenes.push(newScene);
    job.requestedDuration += duration;

    try {
      const extras = jobExtrasStore.get(job.id) || {};
      const result = await renderSingleScene({
        jobId: job.id,
        scene: newScene,
        mode: job.mode,
        aspectRatio: job.aspectRatio,
        resolution: job.resolution,
        previousInteractionId: lastScene?.interactionId,
        referenceImages: extras.referenceImages,
      });

      newScene.videoUrl = result.videoUrl;
      newScene.interactionId = result.interactionId;
      newScene.status = 'completed';
      return res.json({ job });
    } catch (err) {
      const parsed = parseUpstreamError(err);
      newScene.status = 'failed';
      newScene.error = parsed.message;
      newScene.requiresPaidKey = parsed.requiresPaidKey;
      return res.status(parsed.status).json({
        error: parsed.message,
        requiresPaidKey: parsed.requiresPaidKey,
        job,
      });
    }
  });

  app.get('/api/videos/:filename', (req, res) => {
    const safeName = path.basename(req.params.filename);
    const filePath = path.join(VIDEO_STORAGE_DIR, safeName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Vídeo não encontrado.' });
    }

    const stat = fs.statSync(filePath);
    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': 'video/mp4',
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': stat.size,
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(filePath).pipe(res);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CineForge Studio rodando na porta ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Erro fatal ao iniciar servidor:', err);
  process.exit(1);
});
