import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface NativeSpeechAvailability {
  available: boolean;
  hasPermission: boolean;
}

export interface NativeSpeechStartResult {
  started: boolean;
  permissionDenied?: boolean;
  unavailable?: boolean;
}

export interface NativeSpeechTtsResult {
  available: boolean;
  audioBase64?: string;
  mimeType?: string;
}

export interface NativeSpeechPlugin {
  isAvailable(): Promise<NativeSpeechAvailability>;
  startListening(options?: { language?: string }): Promise<NativeSpeechStartResult>;
  stopListening(): Promise<void>;
  synthesizeSpeech(options: {
    text: string;
    language?: string;
    rate?: number;
    pitch?: number;
  }): Promise<NativeSpeechTtsResult>;
  addListener(
    eventName: 'speechState',
    listenerFunc: (data: { state: 'listening' | 'speech_start' | 'idle' }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechRms',
    listenerFunc: (data: { level: number }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechPartial',
    listenerFunc: (data: { transcript: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechResult',
    listenerFunc: (data: { transcript: string }) => void,
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'speechError',
    listenerFunc: (data: { code: number; reason: string }) => void,
  ): Promise<PluginListenerHandle>;
}

export const NativeSpeech = registerPlugin<NativeSpeechPlugin>('NativeSpeech');

export function isNativeSpeechSupported(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeSpeech');
  } catch {
    return false;
  }
}
