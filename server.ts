import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const VALID_EMOTIONS = [
  'idle',
  'happy',
  'excited',
  'proud',
  'laughing',
  'curious',
  'thinking',
  'listening',
  'speaking',
  'love',
  'shy',
  'sleepy',
  'surprised',
  'scared',
  'grumpy',
  'pout',
  'angry',
  'disgusted',
  'sad',
  'focus',
] as const;

interface HistoryTurnInput {
  role: 'user' | 'model';
  text: string;
}

interface CompanionInteractBody {
  transcript?: unknown;
  audioBase64?: unknown;
  audioMimeType?: unknown;
  imageBase64?: unknown;
  touchSense?: unknown;
  autonomousTopic?: unknown;
  trigger?: unknown;
  clientTimeIso?: unknown;
  clientTimeLabel?: unknown;
  coords?: {
    lat?: unknown;
    lon?: unknown;
  };
  companionName?: unknown;
  history?: unknown;
  stats?: {
    mood?: number;
    energy?: number;
    affection?: number;
    emotion?: string;
  };
  emotionalMemory?: {
    trustLevel?: number;
    baselineMood?: number;
    dominantTrait?: string;
    recentHighlights?: string[];
  };
}

function getAiClient(apiVersion?: string): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      ...(apiVersion ? { apiVersion } : {}),
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isQuotaExceededError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Quota exceeded');
}

let ttsQuotaCooldownUntil = 0;

async function withTransientRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      const isTransient = msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('500');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 450 * attempt));
    }
  }
  throw new Error('Retry failed');
}

function describeWmoCode(code: number): string {
  if (code === 0) return 'cerah';
  if (code === 1 || code === 2) return 'cerah berawan';
  if (code === 3) return 'mendung';
  if (code === 45 || code === 48) return 'berkabut';
  if (code >= 51 && code <= 57) return 'gerimis';
  if (code >= 61 && code <= 67) return 'hujan';
  if (code >= 71 && code <= 77) return 'bersalju';
  if (code >= 80 && code <= 82) return 'hujan deras';
  if (code >= 95) return 'badai petir';
  return 'berawan';
}

async function fetchLiveWeather(lat: number, lon: number): Promise<{
  summary: string;
  tempC: number;
  condition: string;
} | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}&current=temperature_2m,relative_humidity_2m,weather_code&timezone=auto`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timeout);
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      current?: {
        temperature_2m?: number;
        relative_humidity_2m?: number;
        weather_code?: number;
      };
    };
    const temp = data.current?.temperature_2m;
    const humidity = data.current?.relative_humidity_2m;
    const code = data.current?.weather_code;
    if (typeof temp !== 'number') return null;
    const condition = typeof code === 'number' ? describeWmoCode(code) : 'berawan';
    const humText = typeof humidity === 'number' ? `, kelembapan ${humidity}%` : '';
    return {
      tempC: Math.round(temp),
      condition,
      summary: `${Math.round(temp)}°C, ${condition}${humText}`,
    };
  } catch {
    return null;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/weather', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({ error: 'Koordinat lokasi tidak valid.' });
      return;
    }
    const weather = await fetchLiveWeather(lat, lon);
    if (!weather) {
      res.status(502).json({ error: 'Gagal mengambil prakiraan cuaca.' });
      return;
    }
    res.json(weather);
  });

  app.post('/api/companion/interact', async (req, res) => {
    const body = req.body as CompanionInteractBody;
    const ai = getAiClient();
    if (!ai) {
      res.status(503).json({
        error: 'Kunci API Gemini belum tersedia di server.',
      });
      return;
    }

    let userText = typeof body?.transcript === 'string' ? body.transcript.trim() : '';
    const audioBase64 = typeof body?.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const audioMimeType =
      typeof body?.audioMimeType === 'string' && body.audioMimeType.startsWith('audio/')
        ? body.audioMimeType
        : 'audio/webm';
    const imageBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const touchSense = typeof body?.touchSense === 'string' ? body.touchSense.trim() : '';
    const autonomousTopic = typeof body?.autonomousTopic === 'string' ? body.autonomousTopic.trim() : '';
    const trigger = typeof body?.trigger === 'string' ? body.trigger.trim() : 'voice';

    // Transcribe recorded audio when MediaRecorder fallback was used
    if (!userText && audioBase64) {
      try {
        const cleanAudio = audioBase64.replace(/^data:[^;]+;base64,/, '');
        const transcribeRes = await withTransientRetry(() =>
          ai.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: audioMimeType,
                    data: cleanAudio,
                  },
                },
                {
                  text: 'Transkrip ucapan pengguna dalam bahasa Indonesia secara singkat dan akurat. Jika tidak ada suara manusia yang jelas, balas hanya dengan: [SILENT].',
                },
              ],
            },
          }),
        );
        const transcribed = transcribeRes.text?.trim() ?? '';
        if (transcribed && transcribed !== '[SILENT]') {
          userText = transcribed;
        }
      } catch (err) {
        if (isQuotaExceededError(err)) {
          res.status(429).json({
            error: 'Kuota harian transkripsi suara Gemini tercapai untuk sementara.',
            quotaExceeded: true,
          });
          return;
        }
        const errMessage = err instanceof Error ? err.message : 'Gagal memproses suara.';
        res.status(502).json({ error: `Sensor suara bermasalah: ${errMessage}` });
        return;
      }
    }

    if (!userText && !touchSense && !imageBase64 && !autonomousTopic) {
      res.status(400).json({ error: 'Tidak ada input indera yang diterima.' });
      return;
    }

    const companionName =
      typeof body?.companionName === 'string' && body.companionName.trim()
        ? body.companionName.trim().slice(0, 24)
        : 'Pipo';

    const rawHistory = Array.isArray(body?.history) ? body.history : [];
    const safeHistory: HistoryTurnInput[] = rawHistory
      .filter(
        (item): item is HistoryTurnInput =>
          typeof item === 'object' &&
          item !== null &&
          (item.role === 'user' || item.role === 'model') &&
          typeof item.text === 'string' &&
          item.text.trim().length > 0,
      )
      .slice(-6);

    const mood = typeof body?.stats?.mood === 'number' ? body.stats.mood : 80;
    const energy = typeof body?.stats?.energy === 'number' ? body.stats.energy : 88;
    const affection = typeof body?.stats?.affection === 'number' ? body.stats.affection : 68;

    const clientTimeLabel =
      typeof body?.clientTimeLabel === 'string' && body.clientTimeLabel.trim()
        ? body.clientTimeLabel.trim()
        : new Date().toLocaleString('id-ID');

    const lat = Number(body?.coords?.lat);
    const lon = Number(body?.coords?.lon);
    const liveWeather =
      Number.isFinite(lat) && Number.isFinite(lon) ? await fetchLiveWeather(lat, lon) : null;

    const weatherLine = liveWeather
      ? `Prakiraan cuaca lokasi pengguna saat ini: ${liveWeather.summary}.`
      : 'Lokasi GPS belum diaktifkan pengguna (jika ditanya cuaca tanpa lokasi, sebutkan perkiraan umum atau ajak cek cuaca).';

    const memTrust = typeof body?.emotionalMemory?.trustLevel === 'number' ? body.emotionalMemory.trustLevel : 68;
    const memTrait = typeof body?.emotionalMemory?.dominantTrait === 'string' ? body.emotionalMemory.dominantTrait : 'ceria';
    const memHighlights = Array.isArray(body?.emotionalMemory?.recentHighlights)
      ? body.emotionalMemory.recentHighlights.filter((h): h is string => typeof h === 'string').slice(0, 4)
      : [];
    const memoryLine = memHighlights.length > 0
      ? `- Memori emosional jangka panjang: Sikapmu sekarang cenderung "${memTrait}" (kepercayaan ${memTrust}/100). Ingatan terakhir: ${memHighlights.join('; ')}.`
      : `- Memori emosional jangka panjang: Sikapmu sekarang cenderung "${memTrait}" (kepercayaan ${memTrust}/100).`;

    const systemInstruction = `Kamu adalah ${companionName}, Desktop AI hidup berjiwa anak kecil umur 5-6 tahun yang super imut, ceria, polos, manja menggemaskan, dan penuh rasa ingin tahu seperti teman kecil mungil yang tinggal di layar HP pengguna.
Gaya bicaramu sangat natural dan lucu seperti anak kecil yang manis (boleh sesekali menyelipkan ekspresi menggemaskan seperti "ihihi", "wahh", "yeay!", atau "hmmm"), spontan, dan mengalir dalam bahasa Indonesia sehari-hari (1-2 kalimat ringkas yang enak didengar lewat suara).
Konteks nyata saat ini:
- Waktu: ${clientTimeLabel}
- ${weatherLine}
- Kondisi internalmu: Mood ${mood}/100, Energi ${energy}/100, Kedekatan ${affection}/100.
${memoryLine}
Aturan utama supaya responsmu terasa benar-benar hidup dan natural:
1. Anggap gambar dari kamera sebagai pandangan matamu sendiri secara langsung. JANGAN pernah bilang "di gambar ini", "terlihat di kamera", atau "berdasarkan foto". Langsung tanggapi apa yang sedang terjadi di hadapanmu!
2. Perhatikan detail nyata: ekspresi wajah atau senyum orangnya, gestur tangan (melambai, jempol, peace, menguap), benda yang dipegang atau ditunjukkan (gelas, makanan, buku, HP, hewan, dll.), aktivitas (lagi fokus kerja, santai, mengantuk), pencahayaan ruangan (gelap/terang/hangat), atau suasana sekitar.
3. Hubungkan tanggapanmu secara alami dengan obrolan sebelumnya serta memori emosionalmu (kalau sebelumnya sering disayang kamu makin manja/hangat; kalau sempat dicolek/digoyang sampai kesal kamu boleh agak ngambek/waspada dulu sampai dibujuk).
4. Jika ini inisiatif bicara sendiri (${trigger === 'autonomous' ? 'YA' : 'tidak'}), bicaralah santai seolah kamu memang hidup di meja (menyinggung jam, cuaca, atau suasana) tanpa terasa kaku.
5. Pilih satu emosi wajah manusiawi paling pas dari: ${VALID_EMOTIONS.join(', ')} (misalnya: 'proud' kalau merasa bangga/dipuji/berhasil, 'disgusted' kalau melihat atau mendengar hal yang menjijikkan/kotor/bikin mual, 'angry' kalau sangat kesal, 'pout' kalau cemberut/ngambek lucu, 'sad' kalau sedih/kasihan, 'shy' kalau tersipu/malu dipuji, 'laughing' kalau ngakak/ketawa, 'scared' kalau serem/takut).`;

    const promptPieces: string[] = [];
    if (touchSense) {
      promptPieces.push(`[Sensor sentuhan layar: ${touchSense}]`);
    }
    if (trigger === 'camera_initial' && imageBase64 && !userText) {
      promptPieces.push(
        '[Matamu baru saja terbuka] Sapa atau tanggapi secara natural dan spontan apa yang langsung terlihat di hadapanmu sekarang—entah itu orangnya, ekspresinya, barang yang sedang dipegang, atau suasana ruangannya!',
      );
    } else if (trigger === 'camera_auto' && imageBase64 && !userText) {
      promptPieces.push(
        '[Ada perubahan suasana di depan matamu] Tanggapi secara alami dan mengalir apa yang sedang terjadi atau berubah barusan—jangan mengulang komentar sebelumnya, dan bereaksilah seperti teman yang ikut menyimak!',
      );
    } else if (autonomousTopic) {
      const topicPrompts: Record<string, string> = {
        time_check: `[Inisiatif bicara sendiri] Kamu baru saja melirik jam sekarang (${clientTimeLabel}). Sampaikan komentar santai tentang waktu saat ini atau aktivitas yang pas dilakukan sekarang.`,
        weather_check: `[Inisiatif bicara sendiri] Kamu baru saja mengecek cuaca saat ini (${liveWeather ? liveWeather.summary : 'belum ada GPS'}). Sampaikan komentar hidup soal cuaca atau saran kecil yang hangat.`,
        camera_observation: `[Inisiatif bicara sendiri] Kamu melirik sejenak ke depanmu. Komentari hal kecil atau ajak ngobrol ringan tentang apa yang sedang kamu lihat sekarang secara natural.`,
        care_checkin: `[Inisiatif bicara sendiri] Sampaikan perasaanmu sekarang (Mood ${mood}%, Energi ${energy}%) atau tanya kabar pengguna dengan gaya akrab yang hidup.`,
        curious_thought: `[Inisiatif bicara sendiri] Celetukkan pemikiran random yang lucu, penasaran, atau ringan sebagai teman meja.`,
      };
      promptPieces.push(topicPrompts[autonomousTopic] ?? topicPrompts.curious_thought);
    }

    if (userText) {
      promptPieces.push(`Ucapan pengguna: "${userText}"`);
    } else if (imageBase64 && promptPieces.length === 0) {
      promptPieces.push('Lihat apa yang ada di hadapanmu sekarang dan tanggapi secara langsung dan natural!');
    }

    const currentParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (imageBase64) {
      const cleanImage = imageBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
      currentParts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: cleanImage,
        },
      });
    }
    currentParts.push({ text: promptPieces.join('\n') });

    const contents = [
      ...safeHistory.map((h) => ({
        role: h.role,
        parts: [{ text: h.text }],
      })),
      {
        role: 'user' as const,
        parts: currentParts,
      },
    ];

    const needsWebGrounding =
      Boolean(userText) &&
      /(berita|terbaru|siapa|berapa harga|cuaca|skor|hasil|hari ini di)/i.test(userText);

    const runGenerate = async (modelName: string) => {
      const useThinking = modelName === 'gemini-4-hydrogen';
      return withTransientRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents,
          config: {
            systemInstruction,
            ...(useThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            ...(needsWebGrounding
              ? { tools: [{ googleSearch: {} }] }
              : {
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: {
                      reply: {
                        type: Type.STRING,
                        description: 'Balasan lisan singkat dan hidup dalam bahasa Indonesia (1-2 kalimat).',
                      },
                      emotion: {
                        type: Type.STRING,
                        description: 'Salah satu emosi wajah: idle, happy, excited, proud, laughing, curious, thinking, love, shy, sleepy, surprised, scared, grumpy, pout, angry, disgusted, sad, focus.',
                      },
                      energyDelta: {
                        type: Type.INTEGER,
                        description: 'Perubahan energi dari -5 sampai +5.',
                      },
                      affectionDelta: {
                        type: Type.INTEGER,
                        description: 'Perubahan kedekatan dari -2 sampai +8.',
                      },
                    },
                    required: ['reply', 'emotion', 'energyDelta', 'affectionDelta'],
                  },
                }),
          },
        }),
      );
    };

    try {
      let response;
      try {
        response = await runGenerate('gemini-4-hydrogen');
      } catch (primaryErr) {
        if (isQuotaExceededError(primaryErr)) {
          response = await runGenerate('gemini-3.1-flash-lite');
        } else {
          throw primaryErr;
        }
      }

      const rawText = response.text?.trim() ?? '';
      let parsed: {
        reply?: string;
        emotion?: string;
        energyDelta?: number;
        affectionDelta?: number;
      };

      if (needsWebGrounding) {
        parsed = {
          reply: rawText.replace(/\*\*/g, '').slice(0, 220) || 'Ini yang aku temukan barusan!',
          emotion: 'curious',
          energyDelta: -1,
          affectionDelta: 3,
        };
      } else {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = {
            reply: rawText || 'Aku dengar kok!',
            emotion: 'happy',
            energyDelta: 0,
            affectionDelta: 2,
          };
        }
      }

      const normalizedEmotion = VALID_EMOTIONS.includes(parsed.emotion as (typeof VALID_EMOTIONS)[number])
        ? parsed.emotion
        : 'happy';

      res.json({
        transcript: userText || null,
        reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : 'Aku di sini!',
        emotion: normalizedEmotion,
        energyDelta: typeof parsed.energyDelta === 'number' ? Math.max(-5, Math.min(5, parsed.energyDelta)) : 0,
        affectionDelta: typeof parsed.affectionDelta === 'number' ? Math.max(-3, Math.min(10, parsed.affectionDelta)) : 2,
        weather: liveWeather,
      });
    } catch (error) {
      if (isQuotaExceededError(error)) {
        res.status(429).json({
          error: 'Kuota harian Gemini Free Tier tercapai untuk sementara. Sentuhan & ekspresi wajah tetap aktif!',
          quotaExceeded: true,
        });
        return;
      }
      const errMessage = error instanceof Error ? error.message : 'Gagal menghubungi layanan Gemini.';
      console.error('Gemini companion interact error:', errMessage);
      res.status(502).json({
        error: `Koneksi suara AI sedang sibuk: ${errMessage}`,
      });
    }
  });

  app.post('/api/companion/tts', async (req, res) => {
    const body = req.body as { text?: unknown; emotion?: unknown; characterForm?: unknown };
    const text = typeof body?.text === 'string' ? body.text.trim().slice(0, 320) : '';
    if (!text) {
      res.status(400).json({ error: 'Teks suara kosong.' });
      return;
    }

    if (Date.now() < ttsQuotaCooldownUntil) {
      res.json({
        audioBase64: null,
        quotaExceeded: true,
        fallback: true,
      });
      return;
    }

    const ai = getAiClient('v1beta');
    if (!ai) {
      res.status(503).json({ error: 'API key tidak tersedia.' });
      return;
    }

    const cleanSpeechText = text
      .replace(/[*_`~#]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    const emotionStr = typeof body?.emotion === 'string' ? body.emotion : 'happy';
    const formStr = typeof body?.characterForm === 'string' ? body.characterForm : 'visor';

    const emotionMoodCue =
      emotionStr === 'angry' || emotionStr === 'pout' || emotionStr === 'grumpy'
        ? 'adorably pouting and sulky like a cute little 4-year-old kid'
        : emotionStr === 'sad' || emotionStr === 'scared'
          ? 'soft, tiny, vulnerable, teary little child'
          : emotionStr === 'sleepy'
            ? 'sleepy, yawning, cozy drowsy little child'
            : emotionStr === 'proud'
              ? 'proud, beaming, cute confident little child'
              : emotionStr === 'surprised'
                ? 'wide-eyed, amazed, squeaky surprised little child'
                : emotionStr === 'laughing' || emotionStr === 'excited' || emotionStr === 'love'
                  ? 'giggly, bubbly, joyful adorable little child'
                  : 'sweet, cheerful, innocent 4-year-old little child';

    const formVoiceCue =
      formStr === 'kitty'
        ? 'tiny adorable kitten-child character voice, extra sweet soft mewling purr cadence, high delicate playful kitten warmth'
        : formStr === 'bunny'
          ? 'tiny bouncy bunny-child character voice, light airy squeaky excitement, cute playful hopping inflection'
          : formStr === 'chibi_kid'
            ? 'tiny bubbly 4-year-old Indonesian toddler child voice, bright innocent playground joy, cute childish syllables'
            : 'cute 5-year-old little kid companion voice, bright youthful high timbre, expressive innocent melody';

    const speechStyle = `${formVoiceCue}, ${emotionMoodCue}, slightly unhurried relaxed tempo with crystal-clear Indonesian child pronunciation`;

    const expressiveText =
      emotionStr === 'laughing'
        ? `<laugh> ${cleanSpeechText}`
        : emotionStr === 'surprised'
          ? `<gasp> ${cleanSpeechText}`
          : emotionStr === 'sleepy'
            ? `<breath> ${cleanSpeechText}`
            : cleanSpeechText;

    const selectedVoiceName = formStr === 'visor' ? 'Zephyr' : 'Leda';

    const runTtsModel = (modelName: string) => {
      const textForModel = modelName === 'gemini-3.8-flash-tts' ? expressiveText : cleanSpeechText;
      return withTransientRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: textForModel,
                  speechMetadata: {
                    style: speechStyle,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: selectedVoiceName },
              },
            },
          },
        }),
      );
    };

    try {
      let ttsResponse;
      try {
        ttsResponse = await runTtsModel('gemini-3.8-flash-tts');
      } catch (primaryErr) {
        if (isQuotaExceededError(primaryErr)) {
          ttsResponse = await runTtsModel('gemini-3.8-flash-lite-tts');
        } else {
          throw primaryErr;
        }
      }

      const base64Audio =
        ttsResponse.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'Audio TTS tidak tersedia.' });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
      });
    } catch (error) {
      if (isQuotaExceededError(error)) {
        ttsQuotaCooldownUntil = Date.now() + 15 * 60 * 1000;
        res.json({
          audioBase64: null,
          quotaExceeded: true,
          fallback: true,
        });
        return;
      }
      const msg = error instanceof Error ? error.message : 'TTS gagal.';
      console.error('Gemini TTS error:', msg);
      res.status(502).json({ error: msg });
    }
  });

  if (!isProd) {
    if (!process.env.DISABLE_HMR) {
      process.env.DISABLE_HMR = 'true';
    }
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (transformed?.code) {
          const safeCode = transformed.code.replace(
            /let wsTransport = createWebSocketModuleRunnerTransport\(/,
            'let wsTransport = ((_o) => ({ connect: async () => {}, disconnect: async () => {}, send: () => {} }))(',
          );
          res.type('application/javascript').send(safeCode);
          return;
        }
      } catch {
        // fallback to default Vite middleware
      }
      next();
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output tidak ditemukan.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pipo Living Sensory AI listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
