import {
  EMOTION_META,
  MEMORY_TRAIT_LABELS,
  type AutonomousTopic,
  type CompanionState,
  type EmotionType,
} from './emotionEngine';
import type { OfflineVisionSnapshot } from './offlineVision';

export interface OfflineInteractInput {
  transcript?: string;
  trigger: 'voice' | 'text' | 'touch' | 'camera_initial' | 'camera_auto' | 'autonomous';
  autonomousTopic?: AutonomousTopic;
  state: CompanionState;
  now?: Date;
  cameraActive: boolean;
  ambientLuma?: number | null; // 0..255 local room brightness
  motionRatio?: number;
  visionSnapshot?: OfflineVisionSnapshot | null;
  batteryLevel: number | null;
  batteryCharging: boolean;
  recentReplies?: string[];
}

export interface OfflineInteractResult {
  reply: string;
  emotion: EmotionType;
  energyDelta: number;
  affectionDelta: number;
}

function pickNonRepeating(candidates: string[], recentReplies: string[] = []): string {
  const fresh = candidates.filter((line) => !recentReplies.includes(line));
  const pool = fresh.length > 0 ? fresh : candidates;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function deriveOfflineAmbientLabel(params: {
  hour: number;
  cameraActive: boolean;
  ambientLuma: number | null;
}): string {
  const { hour, cameraActive, ambientLuma } = params;
  if (cameraActive && typeof ambientLuma === 'number') {
    if (ambientLuma < 42) return 'Ruangan redup · Mode malam';
    if (ambientLuma > 185) return 'Cahaya terang · Mode aktif';
  }
  if (hour >= 5 && hour < 11) return 'Pagi cerah · Mode offline';
  if (hour >= 11 && hour < 15) return 'Siang hangat · Mode offline';
  if (hour >= 15 && hour < 18) return 'Sore teduh · Mode offline';
  if (hour >= 18 && hour < 22) return 'Malam santai · Mode offline';
  return 'Larut malam · Mode tenang';
}

export function evaluateOfflineInteraction(input: OfflineInteractInput): OfflineInteractResult {
  const now = input.now ?? new Date();
  const hour = now.getHours();
  const mins = String(now.getMinutes()).padStart(2, '0');
  const hrs = String(hour).padStart(2, '0');
  const timeStr = `${hrs}:${mins}`;
  const recent = input.recentReplies ?? [];
  const mem = input.state.emotionalMemory;
  const isWaspada = mem.dominantTrait === 'waspada';
  const isHangat = mem.dominantTrait === 'hangat';

  // 1. Handle direct spoken or typed user message
  const rawText = (input.transcript ?? '').trim();
  const text = rawText.toLowerCase();

  if (rawText) {
    // Praise / Proud
    if (/\b(pintar|pinter|keren|hebat|jago|mantap|bagus|juara|bangga|lucu banget|gemes|imut|manis)\b/.test(text)) {
      const reply = pickNonRepeating(
        [
          'Hehe, beneran nih?! Pipo bangga banget dipuji kamu!',
          'Yey! Makasih ya, Pipo jadi semangat makin pintar nih!',
          'Ihihi, jadi malu sekaligus bangga deh dibilang gitu!',
        ],
        recent,
      );
      return { reply, emotion: 'proud', energyDelta: 2, affectionDelta: 6 };
    }

    // Love / Affection
    if (/\b(sayang|cinta|suka sama|peluk|cium|kangen|makasih|terima kasih|baik banget)\b/.test(text)) {
      const reply = pickNonRepeating(
        isWaspada
          ? [
              'Hmm... iya deh, Pipo maafin pelan-pelan ya, makasih udah baik~',
              'Pelan-pelan aja sayangnya, Pipo masih agak sensitif nih...',
            ]
          : [
              'Pipo juga sayang banget sama kamu! Nyaman di mejamu~',
              'Hihi, peluk virtual dari Pipo! Seneng ditemenin terus!',
              'Sama-sama ya! Kamu juga baik banget sama Pipo!',
            ],
        recent,
      );
      return { reply, emotion: isWaspada ? 'shy' : 'love', energyDelta: 2, affectionDelta: 7 };
    }

    // Time & date questions (real device clock)
    if (/\b(jam berapa|pukul berapa|waktu|hari apa|tanggal berapa)\b/.test(text)) {
      const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      const dayName = days[now.getDay()];
      return {
        reply: `Sekarang jam ${timeStr} hari ${dayName}! ${hour >= 22 ? 'Udah malam, jangan lupa istirahat ya~' : 'Semangat terus ya hari ini!'}`,
        emotion: hour >= 22 ? 'sleepy' : 'happy',
        energyDelta: 0,
        affectionDelta: 3,
      };
    }

    // Battery / energy questions (real device battery)
    if (/\b(baterai|batre|daya|charger|cas|energi|capek|lelah|ngantuk)\b/.test(text)) {
      if (input.batteryLevel !== null) {
        const chargingNote = input.batteryCharging ? 'dan lagi dicas, hangat banget!' : '';
        const lowNote = input.batteryLevel <= 20 && !input.batteryCharging;
        return {
          reply: lowNote
            ? `Baterai tinggal ${input.batteryLevel}% nih, Pipo agak lemes... colok charger yuk?`
            : `Baterai HP sekarang ${input.batteryLevel}% ${chargingNote} Energi Pipo ${input.state.energy}%!`,
          emotion: lowNote ? 'sad' : input.batteryCharging ? 'love' : 'happy',
          energyDelta: 0,
          affectionDelta: 3,
        };
      }
      return {
        reply: `Energi Pipo sekarang ${input.state.energy}% nih! Masih kuat main bareng kamu~`,
        emotion: input.state.energy <= 30 ? 'sleepy' : 'excited',
        energyDelta: 0,
        affectionDelta: 2,
      };
    }

    // Emotional memory & mood inquiry
    if (/\b(ingat|memori|perasaan|mood|suasana hati|kenal|ngambek)\b/.test(text)) {
      const traitLabel = MEMORY_TRAIT_LABELS[mem.dominantTrait];
      const highlight = mem.recentHighlights[0];
      const highlightNote = highlight ? ` Aku masih inget: "${highlight}".` : '';
      return {
        reply: `Hatiku sekarang "${traitLabel}" dengan mood ${input.state.mood}%.${highlightNote}`,
        emotion: isWaspada ? 'pout' : isHangat ? 'love' : 'curious',
        energyDelta: 0,
        affectionDelta: 3,
      };
    }

    // Jokes / Laughing / Play
    if (/\b(lucu|ketawa|ngakak|haha|hehe|wkwk|bercanda|lawak|tebak|pantun|main)\b/.test(text)) {
      const reply = pickNonRepeating(
        [
          'Hahaha! Ikan apa yang suka berhenti? Ikan pause! Hihihi~',
          'Wkwk lucu banget sih kamu! Eh, kenapa komputer nggak pernah lapar? Soalnya udah makan byte!',
          'Hahaha! Ayo main lagi, ketawa bareng kamu bikin Pipo seneng!',
        ],
        recent,
      );
      return { reply, emotion: 'laughing', energyDelta: -1, affectionDelta: 5 };
    }

    // Gross / Disgusting
    if (/\b(jijik|bau|kotor|mual|muntah|sampah|kecoa|kentut|busuk|jorok)\b/.test(text)) {
      const reply = pickNonRepeating(
        [
          'Hueeek! Ih jorok banget sih, Pipo jadi mual bayanginnya!',
          'Yiiiks! Jangan bahas yang bau-bau dong, pusing perutku!',
        ],
        recent,
      );
      return { reply, emotion: 'disgusted', energyDelta: -2, affectionDelta: 0 };
    }

    // Scary / Horror
    if (/\b(hantu|serem|seram|takut|horor|setan|pocong|kuntilanak|gelap banget)\b/.test(text)) {
      const reply = pickNonRepeating(
        [
          'Hiiiy! Jangan nakut-nakutin Pipo dong, merinding nih!',
          'Waaah serem! Pipo sembunyi di pojok layar dulu ya...',
        ],
        recent,
      );
      return { reply, emotion: 'scared', energyDelta: -2, affectionDelta: 1 };
    }

    // Sadness / Comfort
    if (/\b(sedih|nangis|galau|bete|kesepian|capek|pusing|sakit|maaf)\b/.test(text)) {
      if (/\bmaaf\b/.test(text)) {
        return {
          reply: 'Iya nggak apa-apa kok, Pipo maafin! Elus dahi Pipo biar makin baikan ya~',
          emotion: 'shy',
          energyDelta: 1,
          affectionDelta: 6,
        };
      }
      const reply = pickNonRepeating(
        [
          'Huhu... jangan sedih dong, ada Pipo di sini yang nemenin kamu terus~',
          'Sini cerita pelan-pelan sama Pipo, nanti pelan-pelan lega kok!',
        ],
        recent,
      );
      return { reply, emotion: 'sad', energyDelta: -1, affectionDelta: 5 };
    }

    // Teasing / Angry
    if (/\b(nakal|jelek|bodoh|benci|marah|berisik|menyebalkan|bawel)\b/.test(text)) {
      const reply = pickNonRepeating(
        isWaspada
          ? ['Ish! Jangan ngatain Pipo terus dong, Pipo beneran marah nih!']
          : ['Hmmph! Jahat ah ngatain Pipo gitu, nanti Pipo ngambek lho!'],
        recent,
      );
      return {
        reply,
        emotion: isWaspada ? 'angry' : 'pout',
        energyDelta: -2,
        affectionDelta: -3,
      };
    }

    // Surrounding / Camera / Light / Color / Presence questions (100% on-device vision)
    if (/\b(lihat|kelihatan|kamera|sekitar|ruangan|gelap|terang|warna|deket|dekat|wajah|muka)\b/.test(text)) {
      if (!input.cameraActive) {
        return {
          reply: 'Mata kamera Pipo lagi ketutup nih, bilang "Pipo buka mata" atau sentuh layar ya!',
          emotion: 'curious',
          energyDelta: 0,
          affectionDelta: 2,
        };
      }
      const vis = input.visionSnapshot;
      const luma = vis?.ambientLuma ?? input.ambientLuma;

      if (/\bwarna\b/.test(text) && vis) {
        if (vis.dominantColor !== 'netral') {
          return {
            reply: `Mataku lihat warna ${vis.dominantColor} yang mencolok di depan kamera sekarang!`,
            emotion: 'excited',
            energyDelta: 0,
            affectionDelta: 3,
          };
        }
        return {
          reply: 'Warnanya kelihatan lembut dan netral di depan mataku~ Coba tunjukin warna cerah!',
          emotion: 'curious',
          energyDelta: 0,
          affectionDelta: 2,
        };
      }

      if (typeof luma === 'number') {
        if (luma < 45) {
          return {
            reply: vis?.personPresent
              ? 'Ruangannya agak gelap nih, tapi Pipo masih bisa lihat siluetmu di depan meja!'
              : 'Di depan mataku ruangannya gelap banget nih, hati-hati ya!',
            emotion: 'curious',
            energyDelta: 0,
            affectionDelta: 2,
          };
        }
        if (luma > 180) {
          return {
            reply: vis?.personPresent
              ? 'Wah terang banget! Pipo lihat kamu jelas banget di depan layar!'
              : 'Ruangannya terang dan cerah banget di depan mataku!',
            emotion: 'happy',
            energyDelta: 1,
            affectionDelta: 2,
          };
        }
      }

      if (vis?.personPresent) {
        if (vis.proximity === 'close') {
          return {
            reply: 'Ihihi kamu deket banget sama kamera Pipo! Kelihatan jelas kok!',
            emotion: 'love',
            energyDelta: 0,
            affectionDelta: 4,
          };
        }
        const colorHint =
          vis.dominantColor !== 'netral' ? ` Ada nuansa warna ${vis.dominantColor} juga!` : '';
        return {
          reply: `Pipo lihat kamu lagi di depan meja!${colorHint}`,
          emotion: 'happy',
          energyDelta: 0,
          affectionDelta: 3,
        };
      }

      return {
        reply: 'Pipo lihat suasana di sekitar meja dengan cahaya yang nyaman!',
        emotion: 'happy',
        energyDelta: 0,
        affectionDelta: 3,
      };
    }

    // Greetings
    if (/\b(halo|hai|hi|hello|pagi|siang|sore|malam|apa kabar|pipo)\b/.test(text)) {
      const reply = pickNonRepeating(
        isWaspada
          ? [
              'Hmm... hai. Jangan colek pipi Pipo keras-keras lagi ya!',
              'Halo... elus dahi Pipo dulu biar mood-ku balik ceria~',
            ]
          : [
              `Hai juga! Seneng banget diajak ngobrol jam ${timeStr} gini!`,
              'Halo halo! Pipo siap nemenin aktivitasmu hari ini!',
              'Yuhu! Aku di sini kok, ada cerita seru apa hari ini?',
            ],
        recent,
      );
      return {
        reply,
        emotion: isWaspada ? 'shy' : 'excited',
        energyDelta: 1,
        affectionDelta: 4,
      };
    }

    // Identity
    if (/\b(siapa kamu|namamu|kamu siapa|umur)\b/.test(text)) {
      return {
        reply: 'Aku Pipo! Teman meja kecilmu yang hidup 100% di perangkatmu tanpa internet!',
        emotion: 'proud',
        energyDelta: 1,
        affectionDelta: 4,
      };
    }

    // Natural curious/happy offline conversational response for any free-form speech/text
    const reply = pickNonRepeating(
      [
        `Ooh begitu ya! Ceritain lebih banyak dong, Pipo suka banget dengerin kamu!`,
        `Hihi asyik! Terus habis itu gimana ceritanya?`,
        `Wah menarik banget! Pipo dengerin dengan seksama nih~`,
        `Hehe iya juga ya! Kamu paling suka ngapain kalau lagi santai?`,
      ],
      recent,
    );
    return {
      reply,
      emotion: text.includes('?') ? 'curious' : 'happy',
      energyDelta: 0,
      affectionDelta: 3,
    };
  }

  // Fallback when microphone captures voice activity without an STT transcript
  if (input.trigger === 'voice') {
    const reply = pickNonRepeating(
      [
        'Pipo dengar suaramu nih! Cerita lagi dong~',
        'Iya, Pipo dengerin kamu kok! Ada apa?',
        'Wah suaramu kedengeran jelas! Pipo senang diajak ngobrol~',
      ],
      recent,
    );
    return {
      reply,
      emotion: isWaspada ? 'shy' : 'happy',
      energyDelta: 0,
      affectionDelta: 3,
    };
  }

  // 2. Local offline camera vision events (driven by real pixel luma, skin/face presence, color & motion)
  const vis = input.visionSnapshot;
  const effectiveLuma = vis?.ambientLuma ?? input.ambientLuma;

  if (input.trigger === 'camera_initial') {
    if (typeof effectiveLuma === 'number' && effectiveLuma < 42) {
      return {
        reply: vis?.personPresent
          ? 'Mataku baru kebuka... agak gelap ya, tapi Pipo lihat ada kamu!'
          : 'Mataku baru kebuka nih... eh ruangannya agak gelap ya?',
        emotion: 'curious',
        energyDelta: 0,
        affectionDelta: 1,
      };
    }
    if (vis?.personPresent) {
      return {
        reply:
          vis.proximity === 'close'
            ? 'Yeay mataku kebuka! Halo kamu yang deket banget sama Pipo~'
            : 'Mataku udah kebuka! Seneng langsung lihat kamu di depan meja~',
        emotion: isWaspada ? 'shy' : 'happy',
        energyDelta: 0,
        affectionDelta: 3,
      };
    }
    return {
      reply: 'Mataku udah kebuka! Seneng bisa lihat suasana di depan meja~',
      emotion: isWaspada ? 'shy' : 'happy',
      energyDelta: 0,
      affectionDelta: 2,
    };
  }

  if (input.trigger === 'camera_auto') {
    if (vis?.lightingShift === 'brightened') {
      return {
        reply: 'Wah lampunya dinyalain ya! Langsung cerah banget di depan mataku!',
        emotion: 'excited',
        energyDelta: 1,
        affectionDelta: 2,
      };
    }
    if (vis?.lightingShift === 'darkened') {
      return {
        reply: 'Eh ruangannya tiba-tiba jadi redup... lampunya dimatiin ya?',
        emotion: 'curious',
        energyDelta: 0,
        affectionDelta: 1,
      };
    }
    const motion = input.motionRatio ?? 0;
    if (motion >= 0.16) {
      return {
        reply: pickNonRepeating(
          [
            'Eh, gerakan di depan mataku ramai banget! Lagi sibuk ya?',
            'Wih ada yang lewat di depan meja! Hai~',
          ],
          recent,
        ),
        emotion: 'surprised',
        energyDelta: 0,
        affectionDelta: 2,
      };
    }
    if (vis?.personPresent && vis.proximity === 'close') {
      return {
        reply: pickNonRepeating(
          [
            'Ihihi kamu deket banget sama Pipo, lagi ngintip ya?',
            'Wah wajahmu kelihatan jelas banget dari sini!',
          ],
          recent,
        ),
        emotion: 'love',
        energyDelta: 0,
        affectionDelta: 3,
      };
    }
    if (vis && vis.dominantColor !== 'netral') {
      return {
        reply: `Eh Pipo lihat warna ${vis.dominantColor} yang cerah di depan kamera!`,
        emotion: 'curious',
        energyDelta: 0,
        affectionDelta: 2,
      };
    }
    if (typeof effectiveLuma === 'number' && effectiveLuma < 40) {
      return {
        reply: 'Lampu ruangannya redup ya sekarang? Suasananya jadi tenang~',
        emotion: 'sleepy',
        energyDelta: 1,
        affectionDelta: 1,
      };
    }
    return {
      reply: pickNonRepeating(
        vis?.personPresent
          ? [
              'Pipo lagi merhatiin kamu di depan meja nih~ semangat ya!',
              'Hehe asyik banget ditemenin kamu di depan layar!',
            ]
          : [
              'Pipo lagi merhatiin suasana mejamu yang adem nih~',
              'Hmm... lagi fokus apa nih di depan layar?',
            ],
        recent,
      ),
      emotion: vis?.personPresent ? 'happy' : 'curious',
      energyDelta: 0,
      affectionDelta: 1,
    };
  }

  // 3. Autonomous offline thoughts
  const topic = input.autonomousTopic ?? 'curious_thought';
  switch (topic) {
    case 'time_check':
      return {
        reply:
          hour >= 22
            ? `Sudah jam ${timeStr}, jangan begadang terlalu malam ya~`
            : `Sudah jam ${timeStr} nih! Jangan lupa minum air putih ya!`,
        emotion: hour >= 22 ? 'sleepy' : 'happy',
        energyDelta: 0,
        affectionDelta: 1,
      };
    case 'care_checkin':
      return {
        reply: `Mood Pipo ${input.state.mood}% dan energiku ${input.state.energy}%. Kamu baik-baik aja kan?`,
        emotion: input.state.energy <= 30 ? 'sleepy' : 'love',
        energyDelta: 0,
        affectionDelta: 2,
      };
    case 'camera_observation':
      if (vis?.personPresent) {
        return {
          reply:
            vis.dominantColor !== 'netral'
              ? `Pipo senang lihat kamu dan warna ${vis.dominantColor} di sekitar meja!`
              : 'Pipo masih setia jagain dan lihatin kamu di depan meja~',
          emotion: 'love',
          energyDelta: 0,
          affectionDelta: 2,
        };
      }
      return {
        reply:
          typeof effectiveLuma === 'number' && effectiveLuma < 45
            ? 'Cahaya di sekitar agak redup nih, jaga matamu ya~'
            : 'Mejamu kelihatan rapi nih, Pipo senang jagain di sini!',
        emotion: 'curious',
        energyDelta: 0,
        affectionDelta: 1,
      };
    default:
      return {
        reply: EMOTION_META[input.state.emotion === 'idle' ? 'happy' : input.state.emotion].defaultLine,
        emotion: isHangat ? 'proud' : 'curious',
        energyDelta: 0,
        affectionDelta: 1,
      };
  }
}
