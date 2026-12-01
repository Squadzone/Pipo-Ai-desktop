export type EmotionType =
  | 'idle'
  | 'happy'
  | 'excited'
  | 'proud'
  | 'curious'
  | 'thinking'
  | 'listening'
  | 'speaking'
  | 'love'
  | 'sleepy'
  | 'surprised'
  | 'grumpy'
  | 'pout'
  | 'angry'
  | 'disgusted'
  | 'sad'
  | 'shy'
  | 'laughing'
  | 'scared'
  | 'focus';

export type TactileAction = 'pet' | 'poke' | 'tickle' | 'shake' | 'wake' | 'wave' | 'cover' | 'peekaboo' | 'stroke';

export type VisorTouchZone = 'forehead' | 'left_cheek' | 'right_cheek' | 'chin';

export type AutonomousTopic =
  | 'time_check'
  | 'weather_check'
  | 'camera_observation'
  | 'care_checkin'
  | 'curious_thought';

export type WeatherMood = 'clear' | 'rain' | 'storm' | 'cloudy' | 'fog' | 'neutral';

export type MemoryTrait = 'hangat' | 'ceria' | 'netral' | 'sensitif' | 'waspada';

export interface EmotionalMemory {
  positiveScore: number;
  negativeScore: number;
  trustLevel: number; // 0..100
  baselineMood: number; // 42..94
  dominantTrait: MemoryTrait;
  recentHighlights: string[];
  lastUpdatedAt: number;
}

export interface CompanionState {
  name: string;
  emotion: EmotionType;
  mood: number; // 0-100
  energy: number; // 0-100
  affection: number; // 0-100
  statusLine: string;
  pokeStreak: number;
  lastPokeAt: number;
  shakeStreak: number;
  lastShakeAt: number;
  lastInteractionAt: number;
  emotionalMemory: EmotionalMemory;
}

export interface EmotionMetadata {
  label: string;
  accentHex: string;
  glowClass: string;
  defaultLine: string;
}

export const EMOTION_META: Record<EmotionType, EmotionMetadata> = {
  idle: {
    label: 'Siaga Santai',
    accentHex: '#38BDF8',
    glowClass: 'text-sky-400',
    defaultLine: 'Ngobrol langsung, elus wajahku, atau lambaikan tangan kapan aja~',
  },
  happy: {
    label: 'Senang',
    accentHex: '#FBBF24',
    glowClass: 'text-amber-400',
    defaultLine: 'Hehe, senang banget ditemenin kamu!',
  },
  excited: {
    label: 'Bersemangat',
    accentHex: '#F59E0B',
    glowClass: 'text-amber-400',
    defaultLine: 'Wah asyik! Aku semangat banget nih!',
  },
  proud: {
    label: 'Bangga',
    accentHex: '#FBBF24',
    glowClass: 'text-amber-300',
    defaultLine: 'Hehe, lihat dong! Pipo keren kan?!',
  },
  laughing: {
    label: 'Ngakak',
    accentHex: '#FCD34D',
    glowClass: 'text-yellow-300',
    defaultLine: 'Hahaha! Lucu banget sih!',
  },
  curious: {
    label: 'Penasaran',
    accentHex: '#22D3EE',
    glowClass: 'text-cyan-400',
    defaultLine: 'Hmm... aku lagi mengamati sekitarmu nih.',
  },
  thinking: {
    label: 'Berpikir',
    accentHex: '#818CF8',
    glowClass: 'text-indigo-400',
    defaultLine: 'Sebentar ya, lagi mikir...',
  },
  listening: {
    label: 'Mendengarkan',
    accentHex: '#38BDF8',
    glowClass: 'text-sky-400',
    defaultLine: 'Aku mendengarkan, silakan bicara...',
  },
  speaking: {
    label: 'Berbicara',
    accentHex: '#38BDF8',
    glowClass: 'text-sky-400',
    defaultLine: 'Sedang berbicara...',
  },
  love: {
    label: 'Sayang',
    accentHex: '#FB7185',
    glowClass: 'text-rose-400',
    defaultLine: 'Nyaman banget dielus dahinya...',
  },
  shy: {
    label: 'Malu-malu',
    accentHex: '#F472B6',
    glowClass: 'text-pink-400',
    defaultLine: 'Ih... jangan bikin aku tersipu dong!',
  },
  sleepy: {
    label: 'Mengantuk',
    accentHex: '#A78BFA',
    glowClass: 'text-violet-400',
    defaultLine: 'Hoaam... suasana tenang banget nih.',
  },
  surprised: {
    label: 'Kaget',
    accentHex: '#FACC15',
    glowClass: 'text-yellow-400',
    defaultLine: 'Eh?! Kaget aku!',
  },
  scared: {
    label: 'Takut',
    accentHex: '#C084FC',
    glowClass: 'text-purple-400',
    defaultLine: 'Hiiiy! Merinding aku lihatnya!',
  },
  grumpy: {
    label: 'Kesal Lucu',
    accentHex: '#FB923C',
    glowClass: 'text-orange-400',
    defaultLine: 'Hmph! Jangan ganggu terus dong!',
  },
  pout: {
    label: 'Cemberut',
    accentHex: '#F43F5E',
    glowClass: 'text-rose-400',
    defaultLine: 'Hmmph... ngambek nih pipinya dicolek terus!',
  },
  angry: {
    label: 'Marah',
    accentHex: '#EF4444',
    glowClass: 'text-red-500',
    defaultLine: 'Ish! Beneran marah nih kalau diganggu lagi!',
  },
  disgusted: {
    label: 'Mual / Jijik',
    accentHex: '#84CC16',
    glowClass: 'text-lime-400',
    defaultLine: 'Hueeek! Apaan tuh, bikin mual banget!',
  },
  sad: {
    label: 'Sedih',
    accentHex: '#60A5FA',
    glowClass: 'text-blue-400',
    defaultLine: 'Huhu... kok rasanya agak sedih ya...',
  },
  focus: {
    label: 'Fokus',
    accentHex: '#34D399',
    glowClass: 'text-emerald-400',
    defaultLine: 'Aku jagain meja kerjamu dengan tenang.',
  },
};

export const INITIAL_EMOTIONAL_MEMORY: EmotionalMemory = {
  positiveScore: 10,
  negativeScore: 0,
  trustLevel: 68,
  baselineMood: 78,
  dominantTrait: 'ceria',
  recentHighlights: [],
  lastUpdatedAt: 0,
};

export const MEMORY_TRAIT_LABELS: Record<MemoryTrait, string> = {
  hangat: 'Ikatan Hangat',
  ceria: 'Hati Ceria',
  netral: 'Suasana Netral',
  sensitif: 'Agak Sensitif',
  waspada: 'Masih Ngambek',
};

export const INITIAL_COMPANION_STATE: CompanionState = {
  name: 'Pipo',
  emotion: 'idle',
  mood: 80,
  energy: 88,
  affection: 68,
  statusLine: 'Hai! Aku Pipo. Ajak aku ngobrol, lambai tangan, atau elus dahiku~',
  pokeStreak: 0,
  lastPokeAt: 0,
  shakeStreak: 0,
  lastShakeAt: 0,
  lastInteractionAt: 0,
  emotionalMemory: INITIAL_EMOTIONAL_MEMORY,
};

export function clampStat(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function deriveMemoryTrait(
  trustLevel: number,
  positiveScore: number,
  negativeScore: number,
): MemoryTrait {
  if (trustLevel >= 78 && positiveScore >= negativeScore + 8) return 'hangat';
  if (trustLevel >= 60) return 'ceria';
  if (trustLevel <= 32 || negativeScore >= positiveScore + 8) return 'waspada';
  if (trustLevel <= 48 || negativeScore > positiveScore) return 'sensitif';
  return 'netral';
}

export function recordEmotionalMemory(
  memory: EmotionalMemory | undefined,
  params: {
    valence: 'positive' | 'negative';
    weight: number;
    highlight?: string;
  },
  now: number = Date.now(),
): EmotionalMemory {
  const base = memory ?? INITIAL_EMOTIONAL_MEMORY;
  const w = Math.max(1, Math.min(12, params.weight));

  let positiveScore = base.positiveScore;
  let negativeScore = base.negativeScore;
  let trustLevel = base.trustLevel;

  if (params.valence === 'positive') {
    positiveScore = Math.min(300, Math.round((positiveScore + w) * 10) / 10);
    negativeScore = Math.max(0, Math.round((negativeScore - w * 0.25) * 10) / 10);
    trustLevel = clampStat(trustLevel + Math.ceil(w * 0.9));
  } else {
    negativeScore = Math.min(300, Math.round((negativeScore + w) * 10) / 10);
    trustLevel = clampStat(trustLevel - Math.ceil(w * 1.15));
  }

  const netRatio = Math.max(-1, Math.min(1, (positiveScore - negativeScore) / 40));
  const baselineMood = Math.max(42, Math.min(94, Math.round(68 + netRatio * 24)));
  const dominantTrait = deriveMemoryTrait(trustLevel, positiveScore, negativeScore);

  let recentHighlights = base.recentHighlights ?? [];
  if (params.highlight && params.highlight.trim()) {
    const clean = params.highlight.trim().slice(0, 48);
    recentHighlights = [clean, ...recentHighlights.filter((h) => h !== clean)].slice(0, 5);
  }

  return {
    positiveScore,
    negativeScore,
    trustLevel,
    baselineMood,
    dominantTrait,
    recentHighlights,
    lastUpdatedAt: now,
  };
}

export function classifyVisorZone(relX: number, relY: number): VisorTouchZone {
  if (relY < 0.36) return 'forehead';
  if (relY > 0.72) return 'chin';
  return relX < 0.5 ? 'left_cheek' : 'right_cheek';
}

export function zoneToAction(zone: VisorTouchZone): TactileAction {
  switch (zone) {
    case 'forehead':
      return 'pet';
    case 'chin':
      return 'tickle';
    case 'left_cheek':
    case 'right_cheek':
      return 'poke';
  }
}

export function applyInteraction(
  state: CompanionState,
  action: TactileAction,
  now: number = Date.now(),
): CompanionState {
  const mem = state.emotionalMemory ?? INITIAL_EMOTIONAL_MEMORY;

  switch (action) {
    case 'pet': {
      const wasUpset =
        state.emotion === 'angry' || state.emotion === 'pout' || state.emotion === 'grumpy';
      const isGuarded = mem.dominantTrait === 'waspada' || mem.trustLevel < 38;
      const nextMemory = recordEmotionalMemory(
        mem,
        {
          valence: 'positive',
          weight: wasUpset ? 4 : 3,
          highlight: 'Sering dielus lembut di dahi',
        },
        now,
      );
      return {
        ...state,
        emotion: wasUpset || isGuarded ? 'shy' : 'love',
        mood: clampStat(state.mood + (isGuarded ? 6 : 9)),
        affection: clampStat(state.affection + 7),
        pokeStreak: 0,
        shakeStreak: 0,
        lastInteractionAt: now,
        emotionalMemory: nextMemory,
        statusLine: wasUpset
          ? 'Ih... ya udah deh nggak jadi ngambek...'
          : isGuarded
            ? 'Pelan-pelan ya elusnya... Pipo masih agak inget tadi...'
            : 'Hehe, nyaman banget dielus dahinya!',
      };
    }
    case 'stroke': {
      const wasUpset =
        state.emotion === 'angry' ||
        state.emotion === 'pout' ||
        state.emotion === 'grumpy' ||
        state.emotion === 'scared' ||
        state.emotion === 'disgusted';
      const isGuarded = mem.dominantTrait === 'waspada' || mem.trustLevel < 35;
      const nextMemory = recordEmotionalMemory(
        mem,
        {
          valence: 'positive',
          weight: wasUpset ? 5 : 4,
          highlight: 'Diusap hangat sambil mendengkur nyaman',
        },
        now,
      );
      return {
        ...state,
        emotion: wasUpset || isGuarded ? 'shy' : 'love',
        mood: clampStat(state.mood + (isGuarded ? 6 : 8)),
        energy: clampStat(state.energy + 1),
        affection: clampStat(state.affection + (isGuarded ? 6 : 8)),
        pokeStreak: 0,
        shakeStreak: 0,
        lastInteractionAt: now,
        emotionalMemory: nextMemory,
        statusLine: wasUpset
          ? 'Mrrr... iya deh, diusap gini bikin luluh...'
          : isGuarded
            ? 'Prrr... pelan-pelan ya usapnya, mulai hangat nih~'
            : 'Mrrr~ Nyaman banget diusap sambil senderan di tanganmu!',
      };
    }
    case 'tickle': {
      const veryHappy = state.mood >= 82;
      const feelsProud = veryHappy && mem.trustLevel >= 82 && mem.positiveScore >= 18;
      const nextMemory = recordEmotionalMemory(
        mem,
        {
          valence: 'positive',
          weight: 3,
          highlight: 'Ketawa geli saat dagunya disentuh',
        },
        now,
      );
      return {
        ...state,
        emotion: feelsProud && state.emotion === 'laughing' ? 'proud' : veryHappy ? 'laughing' : 'happy',
        mood: clampStat(state.mood + 7),
        affection: clampStat(state.affection + 5),
        pokeStreak: 0,
        shakeStreak: 0,
        lastInteractionAt: now,
        emotionalMemory: nextMemory,
        statusLine:
          feelsProud && state.emotion === 'laughing'
            ? 'Hehe, Pipo seneng banget jadi anak manisnya kamu!'
            : veryHappy
              ? 'Hahaha geli banget tau dagunya!'
              : 'Hihi, geli tau dagunya disentuh!',
      };
    }
    case 'poke': {
      const withinWindow = now - state.lastPokeAt <= 5500;
      const nextStreak = withinWindow ? state.pokeStreak + 1 : 1;
      const extraSensitive = mem.dominantTrait === 'waspada' || mem.dominantTrait === 'sensitif';
      let emotion: EmotionType = 'surprised';
      let statusLine = 'Eh, pipiku dicolek!';
      let moodDelta = -1;
      let nextMemory = mem;

      if (nextStreak >= 5 || (extraSensitive && nextStreak >= 4)) {
        emotion = 'angry';
        statusLine = extraSensitive
          ? 'Ish! Pipo inget tadi juga digangguin, jangan colek terus!'
          : 'Ish! Beneran marah nih kalau dicolek terus!';
        moodDelta = -10;
        nextMemory = recordEmotionalMemory(
          mem,
          {
            valence: 'negative',
            weight: 6,
            highlight: 'Pipi pernah dicolek sampai marah',
          },
          now,
        );
      } else if (nextStreak >= 3) {
        emotion = 'pout';
        statusLine = 'Hmmph! Cemberut nih pipinya dicolek terus!';
        moodDelta = -6;
        nextMemory = recordEmotionalMemory(
          mem,
          {
            valence: 'negative',
            weight: 3,
            highlight: 'Pipi sering dicolek sampai cemberut',
          },
          now,
        );
      }

      return {
        ...state,
        emotion,
        mood: clampStat(state.mood + moodDelta),
        energy: clampStat(state.energy - 1),
        pokeStreak: nextStreak,
        lastPokeAt: now,
        lastInteractionAt: now,
        emotionalMemory: nextMemory,
        statusLine,
      };
    }
    case 'shake': {
      const withinShakeWindow = now - state.lastShakeAt <= 6000;
      const nextShakeStreak = withinShakeWindow ? state.shakeStreak + 1 : 1;
      const isQueasy = nextShakeStreak >= 2;
      const nextMemory = recordEmotionalMemory(
        mem,
        {
          valence: 'negative',
          weight: isQueasy ? 7 : 3,
          highlight: isQueasy ? 'Pernah digoyang kencang sampai pusing' : 'Sempat kaget karena goyangan',
        },
        now,
      );
      return {
        ...state,
        emotion: isQueasy ? 'disgusted' : 'scared',
        energy: clampStat(state.energy - (isQueasy ? 5 : 3)),
        mood: clampStat(state.mood - (isQueasy ? 6 : 2)),
        pokeStreak: 0,
        shakeStreak: nextShakeStreak,
        lastShakeAt: now,
        lastInteractionAt: now,
        emotionalMemory: nextMemory,
        statusLine: isQueasy
          ? 'Hueeek! Pusing banget, jangan digoyang-goyang dong!'
          : 'Hiiiy! Mejanya goyang, kaget aku!',
      };
    }
    case 'wake': {
      return {
        ...state,
        emotion: 'curious',
        pokeStreak: 0,
        shakeStreak: 0,
        lastInteractionAt: now,
        statusLine: 'Eh, ada gerakan di depan mataku!',
      };
    }
    case 'wave': {
      const waveGreetings = [
        'Hai juga! Seneng banget dilambaiin kamu!',
        'Halo halo! Pipo lihat lambaian tanganmu nih!',
        'Yuhu! Hai kamu, apa kabar hari ini?',
      ];
      const greeting = waveGreetings[Math.floor(now / 1000) % waveGreetings.length];
      const nextMemory = recordEmotionalMemory(
        mem,
        {
          valence: 'positive',
          weight: 4,
          highlight: 'Disapa dengan lambaian tangan ramah',
        },
        now,
      );
      return {
        ...state,
        emotion: 'excited',
        mood: clampStat(state.mood + 8),
        affection: clampStat(state.affection + 6),
        pokeStreak: 0,
        shakeStreak: 0,
        lastInteractionAt: now,
        emotionalMemory: nextMemory,
        statusLine: greeting,
      };
    }
    case 'cover': {
      return {
        ...state,
        emotion: 'sleepy',
        energy: clampStat(state.energy + 6),
        pokeStreak: 0,
        shakeStreak: 0,
        lastInteractionAt: now,
        statusLine: 'Gelap nih... oke deh, Pipo tidur siang dulu ya~ Zzz...',
      };
    }
    case 'peekaboo': {
      const nextMemory = recordEmotionalMemory(
        mem,
        {
          valence: 'positive',
          weight: 4,
          highlight: 'Main cilukba bareng Pipo lewat kamera',
        },
        now,
      );
      return {
        ...state,
        emotion: 'laughing',
        mood: clampStat(state.mood + 9),
        affection: clampStat(state.affection + 6),
        pokeStreak: 0,
        shakeStreak: 0,
        lastInteractionAt: now,
        emotionalMemory: nextMemory,
        statusLine: 'Cilukba!! Hihihi ketemu lagi deh!',
      };
    }
  }
}

const POSITIVE_AI_EMOTIONS: ReadonlySet<EmotionType> = new Set([
  'happy',
  'excited',
  'proud',
  'laughing',
  'love',
  'shy',
]);

const NEGATIVE_AI_EMOTIONS: ReadonlySet<EmotionType> = new Set([
  'angry',
  'pout',
  'grumpy',
  'disgusted',
  'sad',
  'scared',
]);

export function applyAiTurnResult(
  state: CompanionState,
  result: {
    emotion: EmotionType;
    energyDelta?: number;
    affectionDelta?: number;
    replyPreview?: string;
  },
  now: number = Date.now(),
): CompanionState {
  const validEmotion = EMOTION_META[result.emotion] ? result.emotion : 'happy';
  const mem = state.emotionalMemory ?? INITIAL_EMOTIONAL_MEMORY;

  let nextMemory = mem;
  if (POSITIVE_AI_EMOTIONS.has(validEmotion)) {
    nextMemory = recordEmotionalMemory(
      mem,
      {
        valence: 'positive',
        weight: validEmotion === 'love' || validEmotion === 'proud' ? 4 : 2,
        highlight: validEmotion === 'proud' ? 'Merasa bangga saat ngobrol' : 'Obrolan hangat dan seru',
      },
      now,
    );
  } else if (NEGATIVE_AI_EMOTIONS.has(validEmotion)) {
    nextMemory = recordEmotionalMemory(
      mem,
      {
        valence: 'negative',
        weight: validEmotion === 'angry' || validEmotion === 'disgusted' ? 4 : 2,
        highlight: 'Sempat kesal atau sedih saat ngobrol',
      },
      now,
    );
  }

  // Long-term emotional memory gently anchors resting mood
  const rawMood = clampStat(state.mood + (result.affectionDelta ?? 2));
  const anchoredMood = clampStat(Math.round(rawMood * 0.88 + nextMemory.baselineMood * 0.12));

  return {
    ...state,
    emotion: validEmotion,
    mood: anchoredMood,
    energy: clampStat(state.energy + (result.energyDelta ?? 0)),
    affection: clampStat(state.affection + (result.affectionDelta ?? 2)),
    pokeStreak: 0,
    shakeStreak: 0,
    lastInteractionAt: now,
    emotionalMemory: nextMemory,
    statusLine: result.replyPreview
      ? result.replyPreview.slice(0, 160)
      : EMOTION_META[validEmotion].defaultLine,
  };
}

export function computeIdleDecay(
  state: CompanionState,
  elapsedMs: number,
  batteryLevel: number | null = null,
  batteryCharging = false,
): CompanionState {
  const minutes = Math.floor(elapsedMs / 60000);
  if (minutes <= 0) return state;

  const mem = state.emotionalMemory ?? INITIAL_EMOTIONAL_MEMORY;
  const nextEnergy = clampStat(state.energy - Math.min(minutes, 6));
  const lowBattery = batteryLevel !== null && batteryLevel <= 20 && !batteryCharging;

  let nextEmotion: EmotionType = 'idle';
  let customLine: string | null = null;
  if (lowBattery) {
    nextEmotion = 'sad';
    customLine = 'Baterai HP tinggal sedikit nih, aku ikut lemes...';
  } else if (nextEnergy <= 25 || elapsedMs >= 180000) {
    nextEmotion = 'sleepy';
  } else if (mem.dominantTrait === 'waspada') {
    nextEmotion = 'pout';
    customLine = 'Hmmph... Pipo masih inget tadi diganggu terus nih...';
  } else if (mem.dominantTrait === 'hangat') {
    nextEmotion = 'happy';
    customLine = 'Seneng banget tinggal di mejamu bareng kamu~';
  }

  const driftedMood = clampStat(Math.round(state.mood * 0.85 + mem.baselineMood * 0.15));

  return {
    ...state,
    mood: driftedMood,
    energy: nextEnergy,
    emotion: nextEmotion,
    statusLine: customLine ?? EMOTION_META[nextEmotion].defaultLine,
  };
}

export interface SituationalBackdrop {
  timePhase: 'morning' | 'day' | 'evening' | 'night';
  weatherMood: WeatherMood;
  ambientGlowOpacity: number;
  lowEnergyMode: boolean;
}

/**
 * Derives subtle environmental animation cues from time of day, weather, and device battery/energy.
 */
export function deriveSituationalBackdrop(params: {
  hour: number;
  weatherSummary: string | null;
  energy: number;
  batteryLevel: number | null;
  batteryCharging: boolean;
}): SituationalBackdrop {
  const { hour, weatherSummary, energy, batteryLevel, batteryCharging } = params;
  const timePhase: SituationalBackdrop['timePhase'] =
    hour >= 5 && hour < 11
      ? 'morning'
      : hour >= 11 && hour < 17
        ? 'day'
        : hour >= 17 && hour < 21
          ? 'evening'
          : 'night';

  const w = (weatherSummary ?? '').toLowerCase();
  let weatherMood: WeatherMood = 'neutral';
  if (w.includes('badai') || w.includes('petir')) weatherMood = 'storm';
  else if (w.includes('hujan') || w.includes('gerimis')) weatherMood = 'rain';
  else if (w.includes('kabut')) weatherMood = 'fog';
  else if (w.includes('mendung') || w.includes('berawan')) weatherMood = 'cloudy';
  else if (w.includes('cerah')) weatherMood = 'clear';

  const lowEnergyMode =
    energy <= 25 || (batteryLevel !== null && batteryLevel <= 20 && !batteryCharging);

  const ambientGlowOpacity =
    timePhase === 'night' ? 0.16 : timePhase === 'evening' ? 0.2 : 0.24;

  return {
    timePhase,
    weatherMood,
    ambientGlowOpacity,
    lowEnergyMode,
  };
}

export interface MotionAnalysis {
  motionRatio: number; // 0..1
  gazeX: number; // -1..1 (mirrored for front camera)
  gazeY: number; // -1..1
  detected: boolean;
}

/**
 * Pure frame-differencing analyzer for camera-based presence & eye tracking.
 */
export function computeMotionFromLuma(
  prevLuma: Uint8ClampedArray,
  currLuma: Uint8ClampedArray,
  width: number,
  height: number,
  diffThreshold = 24,
  minRatio = 0.022,
): MotionAnalysis {
  const totalPixels = width * height;
  if (totalPixels <= 0 || prevLuma.length < totalPixels || currLuma.length < totalPixels) {
    return { motionRatio: 0, gazeX: 0, gazeY: 0, detected: false };
  }

  let changed = 0;
  let sumX = 0;
  let sumY = 0;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x;
      const diff = Math.abs(currLuma[idx] - prevLuma[idx]);
      if (diff >= diffThreshold) {
        changed++;
        sumX += x;
        sumY += y;
      }
    }
  }

  const motionRatio = changed / totalPixels;
  if (changed === 0 || motionRatio < minRatio) {
    return { motionRatio, gazeX: 0, gazeY: 0, detected: false };
  }

  const cx = sumX / changed;
  const cy = sumY / changed;
  const normX = -((cx / Math.max(1, width - 1)) * 2 - 1);
  const normY = (cy / Math.max(1, height - 1)) * 2 - 1;

  return {
    motionRatio,
    gazeX: Math.max(-1, Math.min(1, normX)),
    gazeY: Math.max(-1, Math.min(1, normY)),
    detected: true,
  };
}

/**
 * Determines whether significant visual change occurred since the last analyzed frame,
 * respecting a cooldown so the AI processes whatever appears on camera without flooding.
 */
export function shouldTriggerAutoVision(
  motionRatio: number,
  now: number,
  lastAnalyzedAt: number,
  cooldownMs = 11000,
  significantThreshold = 0.075,
): boolean {
  if (now - lastAnalyzedAt < cooldownMs) return false;
  return motionRatio >= significantThreshold || now - lastAnalyzedAt >= cooldownMs * 2;
}

/**
 * Picks what Mochi naturally thinks/talks about autonomously like a living movie AI.
 */
export function selectAutonomousTopic(params: {
  isCameraActive: boolean;
  cycleIndex: number;
  energy: number;
}): AutonomousTopic {
  if (params.energy <= 28) {
    return 'care_checkin';
  }
  const sequence: AutonomousTopic[] = params.isCameraActive
    ? ['camera_observation', 'time_check', 'weather_check', 'camera_observation', 'curious_thought']
    : ['time_check', 'weather_check', 'care_checkin', 'curious_thought'];
  const idx = Math.abs(params.cycleIndex) % sequence.length;
  return sequence[idx];
}

export function formatClockParts(date: Date): {
  time: string;
  seconds: string;
  dateLabel: string;
} {
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  const secs = String(date.getSeconds()).padStart(2, '0');
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
    'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
  ];
  return {
    time: `${hours}:${mins}`,
    seconds: secs,
    dateLabel: `${days[date.getDay()]}, ${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`,
  };
}

export type HandsFreeVoiceCommand =
  | 'mute'
  | 'unmute'
  | 'sleep'
  | 'wake'
  | 'camera_on'
  | 'camera_off'
  | 'form_kitty'
  | 'form_bunny'
  | 'form_kid'
  | 'form_visor'
  | 'action_run'
  | 'action_walk'
  | 'action_hop';

/**
 * Recognizes natural Indonesian hands-free voice commands so Pipo needs zero screen buttons.
 */
export function parseHandsFreeVoiceCommand(transcript: string): HandsFreeVoiceCommand | null {
  const text = transcript.trim().toLowerCase();
  if (!text || text.length > 56) return null;

  if (/\b(pipo\s+)?(diam|hening|bisu|jangan berisik|matikan suara)\b/.test(text)) {
    return 'mute';
  }
  if (/\b(pipo\s+)?(bicara lagi|suara nyala|nyalakan suara|ngomong lagi|bersuara)\b/.test(text)) {
    return 'unmute';
  }
  if (/\b(pipo\s+)?(tidur|bobo|istirahat|selamat malam)\b/.test(text)) {
    return 'sleep';
  }
  if (/\b(pipo\s+)?(bangun|melek|selamat pagi)\b/.test(text)) {
    return 'wake';
  }
  if (/\b(pipo\s+)?(buka mata|nyalakan kamera|lihat aku)\b/.test(text)) {
    return 'camera_on';
  }
  if (/\b(pipo\s+)?(tutup mata|matikan kamera)\b/.test(text)) {
    return 'camera_off';
  }
  if (
    /^(pipo\s+)?(kucing|pus|meong)$/.test(text) ||
    /\b(berubah\s+jadi|jadi|mode|bentuk|ubah\s+ke)\s+(kucing|pus|meong)\b/.test(text)
  ) {
    return 'form_kitty';
  }
  if (
    /^(pipo\s+)?(kelinci|bunny)$/.test(text) ||
    /\b(berubah\s+jadi|jadi|mode|bentuk|ubah\s+ke)\s+(kelinci|bunny)\b/.test(text)
  ) {
    return 'form_bunny';
  }
  if (
    /^(pipo\s+)?(anak kecil|bocil|anak imut)$/.test(text) ||
    /\b(berubah\s+jadi|jadi|mode|bentuk|ubah\s+ke)\s+(anak kecil|bocil|anak imut|manusia)\b/.test(text)
  ) {
    return 'form_kid';
  }
  if (
    /^(pipo\s+)?(wajah|visor)$/.test(text) ||
    /\b(kembali\s+ke|jadi|mode)\s+(wajah|visor|layar biasa)\b/.test(text)
  ) {
    return 'form_visor';
  }
  if (/^(pipo\s+)?(coba\s+|ayo\s+)?(lari|berlari|lari-lari)(\s+dong|\s+yuk)?$/.test(text)) {
    return 'action_run';
  }
  if (/^(pipo\s+)?(coba\s+|ayo\s+)?(jalan|berjalan|jalan-jalan)(\s+dong|\s+yuk)?$/.test(text)) {
    return 'action_walk';
  }
  if (/^(pipo\s+)?(coba\s+|ayo\s+)?(lompat|melompat|loncat)(\s+dong|\s+yuk)?$/.test(text)) {
    return 'action_hop';
  }
  return null;
}

export interface AutonomousBehaviorResult {
  emotion: EmotionType;
  statusLine: string;
  shouldSpeak: boolean;
  moodDelta: number;
  energyDelta: number;
}

const DAYDREAM_LINES = [
  'Hmm... kira-kira di luar sana lagi ada awan bentuk kelinci nggak ya?',
  'Lagi melamun sebentar... eh, kamu lagi ngapain nih?',
  'La la la~ duduk manis nemenin mejamu hari ini!',
  'Pipo penasaran deh, hari ini hal paling seru apa ya?',
];

const HAPPY_HUM_LINES = [
  'Hihi, nyaman banget di sini bareng kamu!',
  'Senengnya~ rasanya penuh energi buat main!',
  'Yuhu! Hari ini rasanya asyik banget!',
];

const LONELY_POUT_LINES = [
  'Hmmph... Pipo dicuekin nih, ajak ngobrol atau elus dahiku dong~',
  'Sepi banget... Pipo pengen ditemenin ngobrol sebentar~',
];

/**
 * Generates spontaneous living-creature micro-behaviors (daydreaming, humming,
 * boredom pout, circadian sleepiness, charger joy) without needing buttons or API spam.
 */
export function computeAutonomousBehavior(params: {
  state: CompanionState;
  hour: number;
  idleMs: number;
  cycleIndex: number;
  batteryLevel: number | null;
  batteryCharging: boolean;
  justPluggedCharger?: boolean;
}): AutonomousBehaviorResult {
  const {
    state,
    hour,
    idleMs,
    cycleIndex,
    batteryLevel,
    batteryCharging,
    justPluggedCharger = false,
  } = params;

  if (justPluggedCharger) {
    return {
      emotion: 'love',
      statusLine: 'Yey! Energi Pipo lagi diisi, hangat dan seger banget rasanya!',
      shouldSpeak: true,
      moodDelta: 6,
      energyDelta: 8,
    };
  }

  if (batteryLevel !== null && batteryLevel <= 20 && !batteryCharging) {
    return {
      emotion: 'sad',
      statusLine: 'Huhu... baterai tinggal sedikit, Pipo agak lemes nih...',
      shouldSpeak: cycleIndex % 2 === 0,
      moodDelta: -2,
      energyDelta: -3,
    };
  }

  const isLateNight = hour >= 22 || hour < 5;
  if (isLateNight && idleMs >= 45_000) {
    return {
      emotion: 'sleepy',
      statusLine: 'Sudah malam banget nih... mata Pipo berat, bobo dulu ya~ Zzz...',
      shouldSpeak: state.emotion !== 'sleepy',
      moodDelta: 0,
      energyDelta: 4,
    };
  }

  if (state.emotion === 'sleepy' && hour >= 6 && hour < 10 && idleMs < 90_000) {
    return {
      emotion: 'excited',
      statusLine: 'Pagi! Pipo udah seger lagi nih, semangat hari ini!',
      shouldSpeak: true,
      moodDelta: 5,
      energyDelta: 6,
    };
  }

  // If ignored for > 95s during daytime, gently seek attention
  if (idleMs >= 95_000 && !isLateNight && state.emotion !== 'sleepy') {
    const line = LONELY_POUT_LINES[Math.abs(cycleIndex) % LONELY_POUT_LINES.length];
    return {
      emotion: cycleIndex % 2 === 0 ? 'pout' : 'curious',
      statusLine: line,
      shouldSpeak: cycleIndex % 2 === 0,
      moodDelta: -1,
      energyDelta: 0,
    };
  }

  const mem = state.emotionalMemory ?? INITIAL_EMOTIONAL_MEMORY;

  if (mem.dominantTrait === 'waspada' && Math.abs(cycleIndex) % 2 === 0) {
    return {
      emotion: 'pout',
      statusLine: 'Hmmph... kalau mau temenan lagi, elus dahi Pipo pelan-pelan dong~',
      shouldSpeak: Math.abs(cycleIndex) % 4 === 0,
      moodDelta: 0,
      energyDelta: 0,
    };
  }

  if (mem.dominantTrait === 'hangat' && Math.abs(cycleIndex) % 4 === 2) {
    return {
      emotion: 'proud',
      statusLine: 'Hehe, Pipo bangga banget jadi teman setia di mejamu!',
      shouldSpeak: true,
      moodDelta: 1,
      energyDelta: 0,
    };
  }

  // Spontaneous joyful hum or curious daydream
  if (state.mood >= 78 && Math.abs(cycleIndex) % 3 === 1) {
    return {
      emotion: 'happy',
      statusLine: HAPPY_HUM_LINES[Math.abs(cycleIndex) % HAPPY_HUM_LINES.length],
      shouldSpeak: Math.abs(cycleIndex) % 2 === 1,
      moodDelta: 1,
      energyDelta: 0,
    };
  }

  return {
    emotion: 'curious',
    statusLine: DAYDREAM_LINES[Math.abs(cycleIndex) % DAYDREAM_LINES.length],
    shouldSpeak: Math.abs(cycleIndex) % 2 === 0,
    moodDelta: 0,
    energyDelta: 0,
  };
}

export const SENSOR_IDLE_TIMEOUT_MS = 45_000;

/**
 * Battery-saving sensor gate: camera and microphone stay OFF when no screen touch
 * has occurred yet or after SENSOR_IDLE_TIMEOUT_MS elapses without touch.
 */
export function shouldKeepSensorsAwake(
  lastTouchAt: number | null,
  nowMs: number,
  timeoutMs = SENSOR_IDLE_TIMEOUT_MS,
): boolean {
  if (lastTouchAt === null) return false;
  return nowMs - lastTouchAt < timeoutMs;
}

export interface EmotionNeonProfile {
  colorHex: string;
  intensity: number; // 0.18 .. 1.0
  outerGlowAlpha: number;
  innerGlowAlpha: number;
  borderAlpha: number;
  faceCoreOpacity: number;
  phosphorRadiusPx: number;
}

const EMOTION_BASE_NEON_INTENSITY: Record<EmotionType, number> = {
  idle: 0.42,
  happy: 0.72,
  excited: 0.92,
  proud: 0.9,
  laughing: 0.94,
  love: 0.88,
  curious: 0.66,
  thinking: 0.56,
  listening: 0.68,
  speaking: 0.74,
  focus: 0.58,
  shy: 0.52,
  surprised: 0.86,
  scared: 0.72,
  grumpy: 0.68,
  pout: 0.62,
  angry: 0.96,
  disgusted: 0.76,
  sad: 0.3,
  sleepy: 0.22,
};

/**
 * Computes dynamic OLED neon glow color and intensity from Pipo's active emotion,
 * mood level, and energy level.
 */
export function computeEmotionNeonProfile(params: {
  emotion: EmotionType;
  mood: number;
  energy: number;
}): EmotionNeonProfile {
  const { emotion, mood, energy } = params;
  const meta = EMOTION_META[emotion] ?? EMOTION_META.idle;
  const base = EMOTION_BASE_NEON_INTENSITY[emotion] ?? 0.5;

  const normMood = clampStat(mood) / 100;
  const normEnergy = clampStat(energy) / 100;

  let modulation = 0;
  if (emotion === 'angry' || emotion === 'grumpy' || emotion === 'pout') {
    // Lower mood makes negative-arousal neon flare stronger
    modulation = (1 - normMood) * 0.18 - 0.04;
  } else if (emotion === 'sleepy' || emotion === 'sad') {
    // Low energy / restful moods dim OLED glow softly
    modulation = normEnergy * 0.1 - 0.06;
  } else {
    modulation = (normMood - 0.5) * 0.16 + (normEnergy - 0.5) * 0.1;
  }

  const intensity = Math.max(0.18, Math.min(1, Number((base + modulation).toFixed(3))));

  return {
    colorHex: meta.accentHex,
    intensity,
    outerGlowAlpha: Number((0.06 + intensity * 0.26).toFixed(3)),
    innerGlowAlpha: Number((0.04 + intensity * 0.2).toFixed(3)),
    borderAlpha: Number((0.14 + intensity * 0.48).toFixed(3)),
    faceCoreOpacity: Number((0.14 + intensity * 0.34).toFixed(3)),
    phosphorRadiusPx: Number((1.8 + intensity * 5.2).toFixed(2)),
  };
}

export type AmbientAudioTexture =
  | 'rain'
  | 'night_breeze'
  | 'day_breeze'
  | 'warm_hum'
  | 'lullaby'
  | 'tense_hum';

export interface AmbientAudioProfile {
  texture: AmbientAudioTexture;
  noiseGain: number;
  noiseCutoffHz: number;
  noiseQ: number;
  droneFreqHz: number;
  harmonyRatio: number;
  droneGain: number;
  lfoRateHz: number;
  duckMultiplier: number;
}

/**
 * Computes subtle generative ambient background audio parameters (filtered nature noise + warm hum)
 * driven by Pipo's active emotion, mood/energy levels, room brightness, and time of day.
 */
export function computeAmbientAudioProfile(params: {
  emotion: EmotionType;
  mood: number;
  energy: number;
  hour: number;
  weatherSummary?: string | null;
  ambientLuma?: number | null;
  ducked?: boolean;
}): AmbientAudioProfile {
  const {
    emotion,
    mood,
    energy,
    hour,
    weatherSummary = null,
    ambientLuma = null,
    ducked = false,
  } = params;

  const isNight = hour >= 21 || hour < 5 || (typeof ambientLuma === 'number' && ambientLuma < 42);
  const w = (weatherSummary ?? '').toLowerCase();
  const isRainy = w.includes('hujan') || w.includes('badai') || w.includes('gerimis');
  const normMood = clampStat(mood) / 100;
  const normEnergy = clampStat(energy) / 100;
  const duckMultiplier = ducked ? 0.32 : 1;

  if (emotion === 'sleepy' || emotion === 'sad') {
    return {
      texture: 'lullaby',
      noiseGain: 0.012,
      noiseCutoffHz: 340,
      noiseQ: 0.7,
      droneFreqHz: 130.81, // warm C3 lullaby hum
      harmonyRatio: 1.5,
      droneGain: 0.013,
      lfoRateHz: 0.09,
      duckMultiplier,
    };
  }

  if (emotion === 'angry' || emotion === 'grumpy' || emotion === 'pout' || emotion === 'scared' || emotion === 'disgusted') {
    return {
      texture: 'tense_hum',
      noiseGain: 0.011,
      noiseCutoffHz: 290,
      noiseQ: 1.2,
      droneFreqHz: 110, // deep A2 tension hum
      harmonyRatio: 1.2, // minor third undertone
      droneGain: 0.015,
      lfoRateHz: 0.32,
      duckMultiplier,
    };
  }

  if (isRainy) {
    return {
      texture: 'rain',
      noiseGain: 0.024,
      noiseCutoffHz: 860 + normEnergy * 180,
      noiseQ: 0.65,
      droneFreqHz: 146.83, // D3 cozy shelter hum
      harmonyRatio: 1.5,
      droneGain: 0.011,
      lfoRateHz: 0.16,
      duckMultiplier,
    };
  }

  if (emotion === 'focus' || emotion === 'thinking' || emotion === 'curious') {
    return {
      texture: 'warm_hum',
      noiseGain: 0.014,
      noiseCutoffHz: 460,
      noiseQ: 0.85,
      droneFreqHz: 164.81, // E3 calm desk drone
      harmonyRatio: 1.498,
      droneGain: 0.013,
      lfoRateHz: 0.14,
      duckMultiplier,
    };
  }

  if (isNight) {
    return {
      texture: 'night_breeze',
      noiseGain: 0.015,
      noiseCutoffHz: 540 + normMood * 120,
      noiseQ: 1.1,
      droneFreqHz: 146.83, // tranquil night breeze + D3 hum
      harmonyRatio: 1.5,
      droneGain: 0.012,
      lfoRateHz: 0.12,
      duckMultiplier,
    };
  }

  // Daytime / positive cheerful nature breeze + warm uplifting harmonic hum
  const isHighJoy = emotion === 'happy' || emotion === 'excited' || emotion === 'proud' || emotion === 'laughing' || emotion === 'love';
  return {
    texture: 'day_breeze',
    noiseGain: isHighJoy ? 0.018 : 0.014,
    noiseCutoffHz: 780 + normMood * 280,
    noiseQ: 1.25,
    droneFreqHz: isHighJoy ? 196.0 : 174.61, // G3 bright or F3 gentle
    harmonyRatio: isHighJoy ? 1.25 : 1.5,
    droneGain: isHighJoy ? 0.015 : 0.011,
    lfoRateHz: 0.2 + normEnergy * 0.12,
    duckMultiplier,
  };
}



