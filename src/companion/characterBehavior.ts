import type { EmotionType, TactileAction } from './emotionEngine';

export type CharacterForm = 'visor' | 'kitty' | 'bunny' | 'chibi_kid';

export type CharacterAction =
  | 'stand'
  | 'walk'
  | 'run'
  | 'hop'
  | 'wave'
  | 'nuzzle'
  | 'curl'
  | 'stomp'
  | 'dance';

export type OfflinePlayMode = 'none' | 'ball' | 'snack' | 'music';

export interface CharacterFormMeta {
  id: CharacterForm;
  label: string;
  title: string;
}

export const CHARACTER_FORM_META: Record<CharacterForm, CharacterFormMeta> = {
  visor: { id: 'visor', label: 'Wajah', title: 'Wajah OLED Pipo' },
  kitty: { id: 'kitty', label: 'Kucing', title: 'Kucing Mungil Pipo' },
  bunny: { id: 'bunny', label: 'Kelinci', title: 'Kelinci Lincah Pipo' },
  chibi_kid: { id: 'chibi_kid', label: 'Anak', title: 'Anak Kecil Imut Pipo' },
};

export const CHARACTER_ACTION_LABELS: Record<CharacterAction, string> = {
  stand: 'Berdiri imut',
  walk: 'Berjalan santai',
  run: 'Berlari lincah',
  hop: 'Melompat riang',
  wave: 'Melambai ramah',
  nuzzle: 'Bermanja-manja',
  curl: 'Meringkuk manis',
  stomp: 'Menghentak lucu',
  dance: 'Bergoyang ceria',
};

export interface CharacterBehaviorState {
  form: CharacterForm;
  action: CharacterAction;
  playMode: OfflinePlayMode;
  stageX: number; // -104 .. 104 inside SVG viewBox 440x286
  targetX: number;
  facing: 1 | -1;
  startedAt: number;
  expiresAt: number | null;
  playExpiresAt: number | null;
  manualLock: boolean;
  triggerSource: 'idle' | 'touch' | 'camera' | 'manual' | 'voice' | 'toy';
  burstKey: number;
}

export interface CharacterKinematicsFrame {
  form: CharacterForm;
  action: CharacterAction;
  playMode: OfflinePlayMode;
  morphBlend: number; // 0 = classic OLED face visor, 1 = full animal/chibi_kid body
  stageX: number;
  facing: 1 | -1;
  stridePhase: number;
  bodyBobY: number;
  bodyLeanDeg: number;
  squashX: number;
  squashY: number;
  leftLegDeg: number;
  rightLegDeg: number;
  leftArmDeg: number;
  rightArmDeg: number;
  tailWagDeg: number;
  earPerkDeg: number;
  dustAlpha: number;
  heartBurstAlpha: number;
  isMoving: boolean;
  ballX: number;
  ballY: number;
  ballVx: number;
  ballVy: number;
  snackProgress: number; // 0..1 progress while approaching & munching snack
}

export const INITIAL_CHARACTER_BEHAVIOR: CharacterBehaviorState = {
  form: 'visor',
  action: 'stand',
  playMode: 'none',
  stageX: 0,
  targetX: 0,
  facing: 1,
  startedAt: 0,
  expiresAt: null,
  playExpiresAt: null,
  manualLock: false,
  triggerSource: 'idle',
  burstKey: 0,
};

export const INITIAL_CHARACTER_KINEMATICS: CharacterKinematicsFrame = {
  form: 'visor',
  action: 'stand',
  playMode: 'none',
  morphBlend: 0,
  stageX: 0,
  facing: 1,
  stridePhase: 0,
  bodyBobY: 0,
  bodyLeanDeg: 0,
  squashX: 1,
  squashY: 1,
  leftLegDeg: 0,
  rightLegDeg: 0,
  leftArmDeg: 0,
  rightArmDeg: 0,
  tailWagDeg: 0,
  earPerkDeg: 0,
  dustAlpha: 0,
  heartBurstAlpha: 0,
  isMoving: false,
  ballX: 46,
  ballY: 160,
  ballVx: 96,
  ballVy: -110,
  snackProgress: 0,
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function approach(current: number, target: number, rate: number, dt: number): number {
  const factor = 1 - Math.exp(-rate * Math.max(0.001, dt));
  return current + (target - current) * factor;
}

/**
 * Adapts a companion reaction line lightly to match Pipo's active form voice personality.
 */
export function adaptStatusLineForForm(line: string, form: CharacterForm): string {
  const trimmed = line.trim();
  if (!trimmed) return line;
  if (form === 'kitty' && !/^(meong|mrrr|prrr)/i.test(trimmed)) {
    return `Meong~ ${trimmed}`;
  }
  if (form === 'bunny' && !/^(hop|boing|ciit)/i.test(trimmed)) {
    return `Hop hop~ ${trimmed}`;
  }
  return trimmed;
}

/**
 * Picks an expressive cute form + locomotion/behavior after a tactile touch or camera gesture.
 */
export function selectBehaviorForTouch(params: {
  action: TactileAction;
  emotion: EmotionType;
  prev: CharacterBehaviorState;
  touchXNorm?: number | null; // -1..1
  now?: number;
  cycle?: number;
}): CharacterBehaviorState {
  const {
    action,
    emotion,
    prev,
    touchXNorm = null,
    now = Date.now(),
    cycle = 0,
  } = params;

  const keepForm = prev.manualLock && prev.form !== 'visor';
  const clampedTouchX = touchXNorm !== null ? clamp(touchXNorm * 82, -88, 88) : null;

  let nextForm: CharacterForm = prev.form;
  let nextAction: CharacterAction = 'stand';
  let durationMs = 13500;
  let targetX = clampedTouchX ?? prev.stageX;
  let facing: 1 | -1 = prev.facing;

  switch (action) {
    case 'stroke':
    case 'pet': {
      nextForm = keepForm ? prev.form : cycle % 4 === 3 ? 'chibi_kid' : 'kitty';
      nextAction = 'nuzzle';
      durationMs = 14000;
      if (clampedTouchX !== null) {
        targetX = clampedTouchX;
        facing = clampedTouchX >= prev.stageX ? 1 : -1;
      } else {
        targetX = 0;
      }
      break;
    }
    case 'tickle': {
      nextForm = keepForm ? prev.form : cycle % 2 === 0 ? 'bunny' : 'chibi_kid';
      nextAction = cycle % 3 === 1 ? 'run' : 'hop';
      durationMs = 13000;
      targetX = nextAction === 'run' ? (prev.stageX >= 0 ? -94 : 94) : clamp(prev.stageX, -56, 56);
      facing = targetX >= prev.stageX ? 1 : -1;
      break;
    }
    case 'poke': {
      if (emotion === 'angry' || emotion === 'pout' || emotion === 'grumpy') {
        nextForm = keepForm ? prev.form : cycle % 2 === 0 ? 'chibi_kid' : 'kitty';
        nextAction = 'stomp';
        durationMs = 11000;
        targetX = clamp(prev.stageX, -42, 42);
      } else {
        nextForm = keepForm ? prev.form : cycle % 2 === 0 ? 'bunny' : 'kitty';
        nextAction = 'hop';
        durationMs = 10000;
        targetX = prev.stageX >= 0 ? -52 : 52;
        facing = targetX >= prev.stageX ? 1 : -1;
      }
      break;
    }
    case 'shake': {
      nextForm = keepForm ? prev.form : cycle % 2 === 0 ? 'kitty' : 'bunny';
      nextAction = 'run';
      durationMs = 10500;
      targetX = prev.stageX >= 0 ? -96 : 96;
      facing = targetX >= prev.stageX ? 1 : -1;
      break;
    }
    case 'wave': {
      nextForm = keepForm ? prev.form : cycle % 2 === 0 ? 'chibi_kid' : 'kitty';
      nextAction = 'wave';
      durationMs = 14000;
      targetX = 0;
      facing = 1;
      break;
    }
    case 'peekaboo': {
      nextForm = keepForm ? prev.form : cycle % 2 === 0 ? 'bunny' : 'chibi_kid';
      nextAction = 'hop';
      durationMs = 13500;
      targetX = 0;
      break;
    }
    case 'cover': {
      nextForm = keepForm ? prev.form : 'kitty';
      nextAction = 'curl';
      durationMs = 16000;
      targetX = 0;
      break;
    }
    case 'wake': {
      nextForm = keepForm ? prev.form : 'chibi_kid';
      nextAction = 'walk';
      durationMs = 12000;
      targetX = prev.stageX >= 0 ? -68 : 68;
      facing = targetX >= prev.stageX ? 1 : -1;
      break;
    }
  }

  return {
    form: nextForm,
    action: nextAction,
    playMode: prev.playMode,
    stageX: prev.stageX,
    targetX,
    facing,
    startedAt: now,
    expiresAt: prev.manualLock ? null : now + durationMs,
    playExpiresAt: prev.playExpiresAt,
    manualLock: prev.manualLock,
    triggerSource: 'touch',
    burstKey: prev.burstKey + 1,
  };
}

/**
 * Picks an adorable animal/chibi_kid transformation & locomotion right after camera processing.
 */
export function selectBehaviorForCamera(params: {
  trigger: 'camera_initial' | 'camera_auto';
  emotion: EmotionType;
  motionRatio: number;
  personPresent?: boolean;
  proximity?: 'close' | 'normal' | 'medium' | 'far' | 'none';
  lightingShift?: 'brightened' | 'darkened' | 'steady' | null;
  prev: CharacterBehaviorState;
  now?: number;
  cycle?: number;
}): CharacterBehaviorState {
  const {
    trigger,
    emotion,
    motionRatio,
    personPresent = false,
    proximity = 'none',
    lightingShift = 'steady',
    prev,
    now = Date.now(),
    cycle = 0,
  } = params;

  const keepForm = prev.manualLock && prev.form !== 'visor';

  if (motionRatio >= 0.15) {
    const form: CharacterForm = keepForm
      ? prev.form
      : cycle % 3 === 0
        ? 'bunny'
        : cycle % 3 === 1
          ? 'kitty'
          : 'chibi_kid';
    const nextTargetX = prev.stageX >= 0 ? -96 : 96;
    return {
      ...prev,
      form,
      action: 'run',
      targetX: nextTargetX,
      facing: nextTargetX >= prev.stageX ? 1 : -1,
      startedAt: now,
      expiresAt: prev.manualLock ? null : now + 13500,
      triggerSource: 'camera',
      burstKey: prev.burstKey + 1,
    };
  }

  if (trigger === 'camera_initial') {
    const form: CharacterForm = keepForm ? prev.form : cycle % 2 === 0 ? 'chibi_kid' : 'kitty';
    return {
      ...prev,
      form,
      action: personPresent ? 'wave' : 'walk',
      stageX: prev.form === 'visor' ? -46 : prev.stageX,
      targetX: personPresent ? 0 : 62,
      facing: 1,
      startedAt: now,
      expiresAt: prev.manualLock ? null : now + 15000,
      triggerSource: 'camera',
      burstKey: prev.burstKey + 1,
    };
  }

  if (lightingShift === 'darkened' || emotion === 'sleepy') {
    return {
      ...prev,
      form: keepForm ? prev.form : 'kitty',
      action: 'curl',
      targetX: 0,
      facing: 1,
      startedAt: now,
      expiresAt: prev.manualLock ? null : now + 15000,
      triggerSource: 'camera',
      burstKey: prev.burstKey + 1,
    };
  }

  if (lightingShift === 'brightened' || emotion === 'excited' || emotion === 'laughing') {
    return {
      ...prev,
      form: keepForm ? prev.form : cycle % 2 === 0 ? 'bunny' : 'chibi_kid',
      action: 'hop',
      targetX: 0,
      facing: 1,
      startedAt: now,
      expiresAt: prev.manualLock ? null : now + 13000,
      triggerSource: 'camera',
      burstKey: prev.burstKey + 1,
    };
  }

  if (personPresent && proximity === 'close') {
    return {
      ...prev,
      form: keepForm ? prev.form : cycle % 2 === 0 ? 'kitty' : 'chibi_kid',
      action: 'nuzzle',
      targetX: 0,
      facing: 1,
      startedAt: now,
      expiresAt: prev.manualLock ? null : now + 13500,
      triggerSource: 'camera',
      burstKey: prev.burstKey + 1,
    };
  }

  if (personPresent || motionRatio >= 0.04) {
    const form: CharacterForm = keepForm
      ? prev.form
      : cycle % 3 === 0
        ? 'chibi_kid'
        : cycle % 3 === 1
          ? 'kitty'
          : 'bunny';
    const action: CharacterAction =
      cycle % 4 === 0 ? 'dance' : cycle % 4 === 1 ? 'walk' : cycle % 4 === 2 ? 'wave' : 'run';
    const nextTargetX = action === 'walk' || action === 'run' ? (prev.stageX >= 0 ? -84 : 84) : 0;
    return {
      ...prev,
      form,
      action,
      targetX: nextTargetX,
      facing: nextTargetX >= prev.stageX ? 1 : -1,
      startedAt: now,
      expiresAt: prev.manualLock ? null : now + 14000,
      triggerSource: 'camera',
      burstKey: prev.burstKey + 1,
    };
  }

  return prev;
}

/**
 * Starts an offline interactive play mode (bouncy ball chase, snack treat, or offline music box dance).
 */
export function selectBehaviorForOfflinePlay(params: {
  playMode: Exclude<OfflinePlayMode, 'none'>;
  prev: CharacterBehaviorState;
  now?: number;
  cycle?: number;
}): CharacterBehaviorState {
  const { playMode, prev, now = Date.now(), cycle = 0 } = params;
  const keepForm = prev.manualLock && prev.form !== 'visor';

  const fallbackForm: CharacterForm =
    playMode === 'ball'
      ? cycle % 2 === 0
        ? 'kitty'
        : 'bunny'
      : playMode === 'snack'
        ? cycle % 3 === 0
          ? 'kitty'
          : cycle % 3 === 1
            ? 'bunny'
            : 'chibi_kid'
        : 'chibi_kid';

  const nextForm = keepForm ? prev.form : prev.form === 'visor' ? fallbackForm : prev.form;
  const nextAction: CharacterAction =
    playMode === 'ball' ? 'run' : playMode === 'snack' ? 'hop' : 'dance';
  const durationMs = playMode === 'snack' ? 5200 : playMode === 'ball' ? 11000 : 8000;

  return {
    ...prev,
    form: nextForm,
    action: nextAction,
    playMode,
    targetX: playMode === 'snack' ? 48 : prev.stageX >= 0 ? -84 : 84,
    facing: playMode === 'snack' ? 1 : prev.stageX >= 0 ? -1 : 1,
    startedAt: now,
    expiresAt: prev.manualLock ? null : now + Math.max(durationMs, 11000),
    playExpiresAt: now + durationMs,
    triggerSource: 'toy',
    burstKey: prev.burstKey + 1,
  };
}

/**
 * Checks whether temporary playMode or animal/child transformations should smoothly conclude.
 */
export function resolveBehaviorExpiry(
  state: CharacterBehaviorState,
  now: number,
): CharacterBehaviorState {
  let next = state;

  if (next.playMode !== 'none' && next.playExpiresAt !== null && now >= next.playExpiresAt) {
    next = {
      ...next,
      playMode: 'none',
      playExpiresAt: null,
      action: next.form === 'visor' ? 'stand' : next.manualLock ? 'stand' : 'walk',
    };
  }

  if (!next.manualLock && next.form !== 'visor' && next.expiresAt !== null && now >= next.expiresAt) {
    next = {
      ...next,
      form: 'visor',
      action: 'stand',
      playMode: 'none',
      playExpiresAt: null,
      targetX: 0,
      expiresAt: null,
      triggerSource: 'idle',
    };
  }

  return next;
}

export interface AutonomousCharacterChoice {
  behavior: CharacterBehaviorState;
  activity: 'ball' | 'snack' | 'music' | 'roam' | 'rest';
  toy: Exclude<OfflinePlayMode, 'none'> | null;
  emotion: EmotionType;
  line: string;
  moodDelta: number;
  energyDelta: number;
}

const AUTONOMOUS_BALL_LINES = [
  'Asyik! Pipo main kejar bola sendiri nih, seru banget!',
  'Hap! Tangkap bolanya~ lari ke kiri, kejar ke kanan!',
  'Hihi, bola memantulnya lincah banget, kejar terus ah!',
];

const AUTONOMOUS_MUSIC_LINES = [
  'La la la~ Pipo lagi pengen joget ikut kotak musik nih!',
  'Hm hmm~ asyik banget goyang ikut irama musik~',
  'Ting ting ting~ Pipo konser mini sendiri di layar!',
];

const AUTONOMOUS_ROAM_LINES: Record<CharacterForm, string[]> = {
  kitty: [
    'Meong~ jalan-jalan santai keliling layar dulu ah~',
    'Mrrr~ kucing mungil Pipo lagi patroli manis di meja nih!',
    'Meong! Lagi pengen lompat-lompat kecil biar nggak bosen~',
  ],
  bunny: [
    'Hop hop~ kelinci Pipo lagi senam pagi di layar!',
    'Boing boing! Lari ke sana ke mari rasanya seger banget!',
    'Hop! Ada sesuatu yang seru nggak di sekitar sini?',
  ],
  chibi_kid: [
    'Tap tap tap~ Pipo jalan-jalan sambil mikirin hal seru nih!',
    'Yuhu! Pipo lagi eksplor layar kanan dan kiri sendirian~',
    'Hehe, melambaikan tangan biar hari ini makin ceria!',
  ],
  visor: [
    'Hmm~ lihat kanan, lihat kiri, nyaman banget tinggal di mejamu!',
    'Lagi santai nih... kira-kira sekarang kamu lagi sibuk apa ya?',
  ],
};

/**
 * Picks spontaneous living behaviors (chasing a bouncy ball, eating a favorite snack,
 * dancing to music box tunes, or roaming around in cute forms) when idle with no user input.
 */
export function selectAutonomousCharacterBehavior(params: {
  prev: CharacterBehaviorState;
  emotion: EmotionType;
  hour: number;
  energy: number;
  now?: number;
  cycle?: number;
}): AutonomousCharacterChoice {
  const { prev, hour, energy, now = Date.now(), cycle = 0 } = params;
  const keepForm = prev.manualLock && prev.form !== 'visor';
  const isLateNight = hour >= 23 || hour < 5;

  if (isLateNight || energy <= 24) {
    const restForm: CharacterForm = keepForm ? prev.form : 'kitty';
    return {
      behavior: {
        ...prev,
        form: restForm,
        action: 'curl',
        playMode: 'none',
        playExpiresAt: null,
        targetX: 0,
        facing: 1,
        startedAt: now,
        expiresAt: prev.manualLock ? null : now + 15000,
        triggerSource: 'idle',
        burstKey: prev.burstKey + 1,
      },
      activity: 'rest',
      toy: null,
      emotion: 'sleepy',
      line: adaptStatusLineForForm(
        'Meringkuk nyaman dulu ah... mata mulai berat nih~ Zzz...',
        restForm,
      ),
      moodDelta: 1,
      energyDelta: 4,
    };
  }

  const slot = Math.abs(cycle) % 6;

  // Slot 0: Autonomous Bouncy Ball Chase
  if (slot === 0) {
    const chosen = selectBehaviorForOfflinePlay({
      playMode: 'ball',
      prev,
      now,
      cycle,
    });
    const line = adaptStatusLineForForm(
      AUTONOMOUS_BALL_LINES[Math.abs(cycle) % AUTONOMOUS_BALL_LINES.length],
      chosen.form,
    );
    return {
      behavior: chosen,
      activity: 'ball',
      toy: 'ball',
      emotion: 'excited',
      line,
      moodDelta: 5,
      energyDelta: -1,
    };
  }

  // Slot 2: Autonomous Snack Time
  if (slot === 2) {
    const chosen = selectBehaviorForOfflinePlay({
      playMode: 'snack',
      prev,
      now,
      cycle: cycle + 1,
    });
    const rawSnackLine =
      chosen.form === 'kitty'
        ? 'Nyam nyam~ Pipo ambil camilan ikan bakar dulu ah!'
        : chosen.form === 'bunny'
          ? 'Nyam nyam~ Pipo ngemil wortel segar biar makin lincah!'
          : 'Nyam nyam~ Makan stroberi manis sendiri dulu ah, enak!';
    return {
      behavior: chosen,
      activity: 'snack',
      toy: 'snack',
      emotion: 'love',
      line: adaptStatusLineForForm(rawSnackLine, chosen.form),
      moodDelta: 6,
      energyDelta: 7,
    };
  }

  // Slot 4: Autonomous Offline Music Box & Dance
  if (slot === 4) {
    const chosen = selectBehaviorForOfflinePlay({
      playMode: 'music',
      prev,
      now,
      cycle,
    });
    const line = adaptStatusLineForForm(
      AUTONOMOUS_MUSIC_LINES[Math.abs(cycle) % AUTONOMOUS_MUSIC_LINES.length],
      chosen.form,
    );
    return {
      behavior: chosen,
      activity: 'music',
      toy: 'music',
      emotion: 'happy',
      line,
      moodDelta: 6,
      energyDelta: 0,
    };
  }

  // Slots 1, 3, 5: Spontaneous morphing + walking/running/hopping/waving
  const roamForms: CharacterForm[] = ['kitty', 'bunny', 'chibi_kid'];
  const nextForm: CharacterForm = keepForm
    ? prev.form
    : roamForms[Math.abs(cycle) % roamForms.length];
  const roamActions: CharacterAction[] = ['walk', 'run', 'hop', 'wave'];
  const nextAction = roamActions[Math.abs(cycle) % roamActions.length];
  const nextTargetX =
    nextAction === 'wave' ? 0 : prev.stageX >= 0 ? -86 : 86;
  const pool = AUTONOMOUS_ROAM_LINES[nextForm];
  const line = pool[Math.abs(cycle) % pool.length];

  return {
    behavior: {
      ...prev,
      form: nextForm,
      action: nextAction,
      playMode: 'none',
      playExpiresAt: null,
      targetX: nextTargetX,
      facing: nextTargetX >= prev.stageX ? 1 : -1,
      startedAt: now,
      expiresAt: prev.manualLock ? null : now + 13000,
      triggerSource: 'idle',
      burstKey: prev.burstKey + 1,
    },
    activity: 'roam',
    toy: null,
    emotion: nextAction === 'run' || nextAction === 'hop' ? 'excited' : 'happy',
    line,
    moodDelta: 2,
    energyDelta: 0,
  };
}

/**
 * Advances continuous 60fps body locomotion, bouncy ball physics, snack treat progress, and morph blending.
 */
export function stepCharacterKinematics(params: {
  behavior: CharacterBehaviorState;
  prevFrame: CharacterKinematicsFrame | null;
  emotion: EmotionType;
  timeSec: number;
  dt: number;
  reducedMotion?: boolean;
}): CharacterKinematicsFrame {
  const { behavior, prevFrame, emotion, timeSec, dt, reducedMotion = false } = params;
  const safeDt = clamp(dt, 0.004, 0.05);
  const prev = prevFrame ?? INITIAL_CHARACTER_KINEMATICS;

  const targetMorph = behavior.form === 'visor' ? 0 : 1;
  const morphBlend = reducedMotion
    ? targetMorph
    : clamp(approach(prev.morphBlend, targetMorph, 9.5, safeDt), 0, 1);

  if (behavior.form === 'visor' && morphBlend < 0.02 && behavior.playMode === 'none') {
    return {
      ...INITIAL_CHARACTER_KINEMATICS,
      form: 'visor',
      action: 'stand',
      morphBlend: 0,
    };
  }

  const action = behavior.action;
  const playMode = behavior.playMode;
  const isPatrol = action === 'walk' || action === 'run';

  // Bouncy ball physics (completely offline 60fps loop!)
  let ballX = prev.ballX;
  let ballY = prev.ballY;
  let ballVx = prev.ballVx;
  let ballVy = prev.ballVy;

  if (playMode === 'ball') {
    if (prev.playMode !== 'ball') {
      ballX = -75;
      ballY = 128;
      ballVx = 115;
      ballVy = -90;
    } else if (!reducedMotion) {
      ballVy += 420 * safeDt; // playful gravity
      ballX += ballVx * safeDt;
      ballY += ballVy * safeDt;

      if (ballX >= 118) {
        ballX = 118;
        ballVx = -Math.abs(ballVx);
      } else if (ballX <= -118) {
        ballX = -118;
        ballVx = Math.abs(ballVx);
      }

      if (ballY >= 244) {
        ballY = 244;
        ballVy = -Math.max(170, Math.abs(ballVy) * 0.86);
      } else if (ballY <= 78) {
        ballY = 78;
        ballVy = Math.abs(ballVy);
      }

      // Character bats the ball upward when running close to it!
      if (Math.abs(ballX - prev.stageX) < 28 && ballY > 195 && ballVy > 0) {
        ballVy = -245;
        ballVx = (ballX >= prev.stageX ? 1 : -1) * (105 + (Math.abs(Math.sin(timeSec * 5)) * 45));
      }
    }
  }

  let snackProgress = 0;
  if (playMode === 'snack') {
    snackProgress = prev.playMode !== 'snack' ? 0.02 : Math.min(1, prev.snackProgress + safeDt * 0.25);
  }

  // Stage X motion: chase ball when ball mode active, approach snack when snack active, or patrol
  let nextStageX = prev.stageX;
  let nextFacing: 1 | -1 = prev.facing;

  if (reducedMotion) {
    nextStageX = clamp(behavior.targetX, -90, 90);
    nextFacing = behavior.facing;
  } else if (playMode === 'ball') {
    const chaseTarget = clamp(ballX, -92, 92);
    const diff = chaseTarget - nextStageX;
    const chaseStep = clamp(diff * 4.5, -135, 135) * safeDt;
    nextStageX = clamp(nextStageX + chaseStep, -94, 94);
    if (Math.abs(diff) > 4) {
      nextFacing = diff >= 0 ? 1 : -1;
    }
  } else if (playMode === 'snack') {
    nextStageX = approach(nextStageX, 26, 4.2, safeDt);
    nextFacing = 1;
  } else if (isPatrol) {
    const speed = action === 'run' ? 112 : 48;
    const limit = 94;
    let dir: 1 | -1 = prev.facing;
    if (nextStageX >= limit - 1) dir = -1;
    else if (nextStageX <= -limit + 1) dir = 1;
    else if (Math.abs(behavior.targetX - nextStageX) > 6 && prev.action !== action) {
      dir = behavior.targetX >= nextStageX ? 1 : -1;
    }

    nextStageX = clamp(nextStageX + dir * speed * safeDt, -limit, limit);
    if (nextStageX >= limit) dir = -1;
    if (nextStageX <= -limit) dir = 1;
    nextFacing = dir;
  } else {
    nextStageX = approach(prev.stageX, clamp(behavior.targetX, -90, 90), 5.5, safeDt);
    nextFacing = Math.abs(behavior.targetX - prev.stageX) > 4
      ? (behavior.targetX >= prev.stageX ? 1 : -1)
      : behavior.facing;
  }

  const strideSpeed =
    action === 'run'
      ? 16.5
      : action === 'walk'
        ? 8.5
        : action === 'hop'
          ? 10.5
          : action === 'dance'
            ? 8.4
            : action === 'stomp'
              ? 12.0
              : 2.8;

  const stridePhase = reducedMotion ? 0 : prev.stridePhase + strideSpeed * safeDt;
  const s = Math.sin(stridePhase);
  const absS = Math.abs(s);

  let bodyBobY = 0;
  let bodyLeanDeg = 0;
  let squashX = 1;
  let squashY = 1;
  let leftLegDeg = 0;
  let rightLegDeg = 0;
  let leftArmDeg = 0;
  let rightArmDeg = 0;
  let tailWagDeg = Math.sin(timeSec * 4.2) * 14;
  let earPerkDeg = Math.sin(timeSec * 2.5) * 4;
  let dustAlpha = 0;
  let heartBurstAlpha = 0;

  switch (action) {
    case 'run': {
      bodyBobY = -absS * 12;
      bodyLeanDeg = nextFacing * 9;
      squashX = 1 + (0.5 - absS) * 0.1;
      squashY = 1 - (0.5 - absS) * 0.1;
      leftLegDeg = s * 38;
      rightLegDeg = -s * 38;
      leftArmDeg = -s * 42;
      rightArmDeg = s * 42;
      tailWagDeg = Math.sin(timeSec * 12) * 28;
      earPerkDeg = -10 + absS * 12;
      dustAlpha = 0.45 + absS * 0.45;
      break;
    }
    case 'walk': {
      bodyBobY = -absS * 5.5;
      bodyLeanDeg = nextFacing * 3.5;
      squashX = 1 + (0.5 - absS) * 0.04;
      squashY = 1 - (0.5 - absS) * 0.04;
      leftLegDeg = s * 24;
      rightLegDeg = -s * 24;
      leftArmDeg = -s * 22;
      rightArmDeg = s * 22;
      tailWagDeg = Math.sin(timeSec * 6.4) * 18;
      earPerkDeg = Math.sin(stridePhase * 2) * 5;
      dustAlpha = absS > 0.72 ? 0.25 : 0.08;
      break;
    }
    case 'hop': {
      const jumpArc = Math.max(0, Math.sin(stridePhase));
      const landing = Math.max(0, -Math.sin(stridePhase));
      bodyBobY = -jumpArc * 26 + landing * 4;
      squashX = 1 + landing * 0.14 - jumpArc * 0.07;
      squashY = 1 - landing * 0.13 + jumpArc * 0.09;
      leftLegDeg = -jumpArc * 20;
      rightLegDeg = jumpArc * 20;
      leftArmDeg = -35 - jumpArc * 38;
      rightArmDeg = 35 + jumpArc * 38;
      earPerkDeg = -14 + jumpArc * 28;
      tailWagDeg = Math.sin(timeSec * 11) * 24;
      dustAlpha = landing * 0.55;
      break;
    }
    case 'wave': {
      bodyBobY = Math.sin(timeSec * 4.5) * 3;
      bodyLeanDeg = Math.sin(timeSec * 3) * 3;
      rightArmDeg = 128 + Math.sin(timeSec * 10.5) * 24;
      leftArmDeg = -14;
      tailWagDeg = Math.sin(timeSec * 8.5) * 22;
      earPerkDeg = Math.sin(timeSec * 5.2) * 8;
      break;
    }
    case 'nuzzle': {
      bodyBobY = Math.sin(timeSec * 3.2) * 3 + 3;
      bodyLeanDeg = Math.sin(timeSec * 2.6) * 7.5;
      squashX = 1.04;
      squashY = 0.96;
      leftArmDeg = -18 + Math.sin(timeSec * 7) * 10;
      rightArmDeg = 18 - Math.sin(timeSec * 7) * 10;
      tailWagDeg = Math.sin(timeSec * 9.5) * 26;
      earPerkDeg = 10 + Math.sin(timeSec * 3.5) * 5;
      heartBurstAlpha = 0.72 + Math.sin(timeSec * 4.5) * 0.22;
      break;
    }
    case 'curl': {
      bodyBobY = 18 + Math.sin(timeSec * 1.4) * 2;
      squashX = 1.08;
      squashY = 0.88 + Math.sin(timeSec * 1.4) * 0.025;
      leftLegDeg = 22;
      rightLegDeg = -22;
      leftArmDeg = 16;
      rightArmDeg = -16;
      tailWagDeg = -18 + Math.sin(timeSec * 1.6) * 6;
      earPerkDeg = 8;
      break;
    }
    case 'stomp': {
      const stompBeat = Math.max(0, Math.sin(stridePhase));
      bodyBobY = -stompBeat * 7 + (1 - stompBeat) * 3;
      bodyLeanDeg = Math.sin(stridePhase * 0.5) * 5;
      squashX = 1 + (1 - stompBeat) * 0.08;
      squashY = 1 - (1 - stompBeat) * 0.08;
      leftLegDeg = stompBeat * 22;
      rightLegDeg = -stompBeat * 14;
      leftArmDeg = 26;
      rightArmDeg = -26;
      earPerkDeg = -12;
      dustAlpha = stompBeat < 0.25 ? 0.35 : 0;
      break;
    }
    case 'dance': {
      bodyBobY = -Math.abs(Math.sin(stridePhase)) * 8;
      bodyLeanDeg = Math.sin(stridePhase * 0.5) * 9;
      leftArmDeg = -45 + Math.sin(stridePhase) * 30;
      rightArmDeg = 45 + Math.sin(stridePhase) * 30;
      leftLegDeg = Math.sin(stridePhase * 0.5) * 14;
      rightLegDeg = -Math.sin(stridePhase * 0.5) * 14;
      tailWagDeg = Math.sin(stridePhase * 1.2) * 28;
      earPerkDeg = Math.sin(stridePhase) * 12;
      break;
    }
    case 'stand':
    default: {
      const happySpeed = emotion === 'happy' || emotion === 'excited' || emotion === 'love' ? 4.4 : 2.1;
      bodyBobY = Math.sin(timeSec * happySpeed) * 2.5;
      bodyLeanDeg = Math.sin(timeSec * 1.5) * 2.2;
      tailWagDeg = Math.sin(timeSec * (emotion === 'love' || emotion === 'happy' ? 7 : 3.2)) * 18;
      earPerkDeg = Math.sin(timeSec * 2.8) * 5;
      if (emotion === 'love') {
        heartBurstAlpha = 0.55;
      }
      break;
    }
  }

  return {
    form: behavior.form,
    action,
    playMode,
    morphBlend,
    stageX: nextStageX,
    facing: nextFacing,
    stridePhase,
    bodyBobY,
    bodyLeanDeg,
    squashX,
    squashY,
    leftLegDeg,
    rightLegDeg,
    leftArmDeg,
    rightArmDeg,
    tailWagDeg,
    earPerkDeg,
    dustAlpha,
    heartBurstAlpha,
    isMoving: isPatrol || action === 'hop' || action === 'dance' || playMode === 'ball',
    ballX,
    ballY,
    ballVx,
    ballVy,
    snackProgress,
  };
}
