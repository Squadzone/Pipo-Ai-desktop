package com.pipo.companion;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.util.ArrayList;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(
    name = "NativeSpeech",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class NativeSpeechPlugin extends Plugin {

    private SpeechRecognizer speechRecognizer;
    private boolean isListening = false;
    private long lastRmsEmitMs = 0L;

    private TextToSpeech textToSpeech;
    private volatile boolean ttsReady = false;
    private volatile boolean ttsInitFailed = false;
    private final Object ttsLock = new Object();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private long ttsSequence = 0L;

    @Override
    public void load() {
        super.load();
        ensureTtsInitialized();
    }

    private void ensureTtsInitialized() {
        synchronized (ttsLock) {
            if (textToSpeech != null || ttsInitFailed) return;
            textToSpeech = new TextToSpeech(getContext(), status -> {
                synchronized (ttsLock) {
                    if (status == TextToSpeech.SUCCESS && textToSpeech != null) {
                        int langRes = textToSpeech.setLanguage(new Locale("id", "ID"));
                        if (langRes == TextToSpeech.LANG_MISSING_DATA || langRes == TextToSpeech.LANG_NOT_SUPPORTED) {
                            langRes = textToSpeech.setLanguage(new Locale("id"));
                        }
                        ttsReady = langRes != TextToSpeech.LANG_MISSING_DATA
                            && langRes != TextToSpeech.LANG_NOT_SUPPORTED;
                        if (!ttsReady) {
                            // Still allow default engine locale if id-ID pack isn't installed
                            ttsReady = textToSpeech.getDefaultEngine() != null;
                        }
                    } else {
                        ttsInitFailed = true;
                        ttsReady = false;
                    }
                    ttsLock.notifyAll();
                }
            });
        }
    }

    @PluginMethod
    public void synthesizeSpeech(PluginCall call) {
        final String text = call.getString("text", "").trim();
        if (text.isEmpty()) {
            JSObject res = new JSObject();
            res.put("available", false);
            call.resolve(res);
            return;
        }

        final float rate = call.getFloat("rate", 0.78f);
        final float pitch = call.getFloat("pitch", 1.24f);
        final String language = call.getString("language", "id-ID");

        ensureTtsInitialized();

        new Thread(() -> {
            synchronized (ttsLock) {
                long deadline = SystemClock.uptimeMillis() + 1400L;
                while (!ttsReady && !ttsInitFailed && SystemClock.uptimeMillis() < deadline) {
                    try {
                        ttsLock.wait(250L);
                    } catch (InterruptedException ignored) {
                        break;
                    }
                }
                if (!ttsReady || textToSpeech == null) {
                    JSObject res = new JSObject();
                    res.put("available", false);
                    call.resolve(res);
                    return;
                }
            }

            final long seq;
            synchronized (ttsLock) {
                seq = ++ttsSequence;
            }
            final String utteranceId = "pipo_utt_" + seq;
            final File outFile = new File(getContext().getCacheDir(), utteranceId + ".wav");
            final AtomicBoolean settled = new AtomicBoolean(false);

            final Runnable timeoutTask = () -> {
                if (settled.compareAndSet(false, true)) {
                    deleteQuietly(outFile);
                    JSObject res = new JSObject();
                    res.put("available", false);
                    call.resolve(res);
                }
            };
            mainHandler.postDelayed(timeoutTask, 4500L);

            textToSpeech.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override
                public void onStart(String uid) {}

                @Override
                public void onDone(String uid) {
                    if (!utteranceId.equals(uid)) return;
                    mainHandler.removeCallbacks(timeoutTask);
                    if (!settled.compareAndSet(false, true)) return;
                    try {
                        byte[] wavBytes = readFileBytes(outFile);
                        if (wavBytes == null || wavBytes.length < 64) {
                            JSObject res = new JSObject();
                            res.put("available", false);
                            call.resolve(res);
                            return;
                        }
                        String b64 = Base64.encodeToString(wavBytes, Base64.NO_WRAP);
                        JSObject res = new JSObject();
                        res.put("available", true);
                        res.put("audioBase64", b64);
                        res.put("mimeType", "audio/wav");
                        call.resolve(res);
                    } catch (Exception ex) {
                        JSObject res = new JSObject();
                        res.put("available", false);
                        call.resolve(res);
                    } finally {
                        deleteQuietly(outFile);
                    }
                }

                @Override
                public void onError(String uid) {
                    if (!utteranceId.equals(uid)) return;
                    mainHandler.removeCallbacks(timeoutTask);
                    if (settled.compareAndSet(false, true)) {
                        deleteQuietly(outFile);
                        JSObject res = new JSObject();
                        res.put("available", false);
                        call.resolve(res);
                    }
                }
            });

            try {
                Locale targetLocale = "id-ID".equalsIgnoreCase(language)
                    ? new Locale("id", "ID")
                    : Locale.forLanguageTag(language);
                textToSpeech.setLanguage(targetLocale);
                textToSpeech.setSpeechRate(Math.max(0.55f, Math.min(1.4f, rate)));
                textToSpeech.setPitch(Math.max(0.8f, Math.min(1.6f, pitch)));
                int synthResult = textToSpeech.synthesizeToFile(text, new Bundle(), outFile, utteranceId);
                if (synthResult != TextToSpeech.SUCCESS && settled.compareAndSet(false, true)) {
                    mainHandler.removeCallbacks(timeoutTask);
                    deleteQuietly(outFile);
                    JSObject res = new JSObject();
                    res.put("available", false);
                    call.resolve(res);
                }
            } catch (Exception ex) {
                mainHandler.removeCallbacks(timeoutTask);
                if (settled.compareAndSet(false, true)) {
                    deleteQuietly(outFile);
                    JSObject res = new JSObject();
                    res.put("available", false);
                    call.resolve(res);
                }
            }
        }).start();
    }

    private static byte[] readFileBytes(File file) {
        if (file == null || !file.exists()) return null;
        try (FileInputStream fis = new FileInputStream(file);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        } catch (Exception ignored) {
            return null;
        }
    }

    private static void deleteQuietly(File file) {
        if (file != null && file.exists()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
        }
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        JSObject ret = new JSObject();
        boolean available = SpeechRecognizer.isRecognitionAvailable(getContext());
        boolean hasPermission = getPermissionState("microphone") == PermissionState.GRANTED;
        ret.put("available", available);
        ret.put("hasPermission", hasPermission);
        call.resolve(ret);
    }

    @PluginMethod
    public void startListening(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "microphonePermissionCallback");
            return;
        }
        beginSpeechRecognition(call);
    }

    @PermissionCallback
    private void microphonePermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            beginSpeechRecognition(call);
        } else {
            JSObject err = new JSObject();
            err.put("code", SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS);
            err.put("reason", "insufficient_permissions");
            notifyListeners("speechError", err);

            JSObject res = new JSObject();
            res.put("started", false);
            res.put("permissionDenied", true);
            call.resolve(res);
        }
    }

    private void beginSpeechRecognition(final PluginCall call) {
        final String language = call.getString("language", "id-ID");

        if (getActivity() == null) {
            JSObject res = new JSObject();
            res.put("started", false);
            call.resolve(res);
            return;
        }

        getActivity().runOnUiThread(() -> {
            if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                JSObject err = new JSObject();
                err.put("code", -1);
                err.put("reason", "recognition_not_available");
                notifyListeners("speechError", err);

                JSObject res = new JSObject();
                res.put("started", false);
                res.put("unavailable", true);
                call.resolve(res);
                return;
            }

            destroyRecognizerOnUiThread();

            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    isListening = true;
                    emitState("listening");
                }

                @Override
                public void onBeginningOfSpeech() {
                    emitState("speech_start");
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                    long now = SystemClock.uptimeMillis();
                    if (now - lastRmsEmitMs < 55L) return;
                    lastRmsEmitMs = now;
                    float normalized = Math.max(0f, Math.min(1f, (rmsdB + 2.0f) / 12.0f));
                    JSObject data = new JSObject();
                    data.put("level", normalized);
                    notifyListeners("speechRms", data);
                }

                @Override
                public void onBufferReceived(byte[] buffer) {}

                @Override
                public void onEndOfSpeech() {}

                @Override
                public void onError(int error) {
                    isListening = false;
                    emitState("idle");
                    JSObject data = new JSObject();
                    data.put("code", error);
                    data.put("reason", mapSpeechErrorReason(error));
                    notifyListeners("speechError", data);
                }

                @Override
                public void onResults(Bundle results) {
                    isListening = false;
                    emitState("idle");
                    String transcript = extractBestTranscript(results);
                    if (transcript != null && !transcript.isEmpty()) {
                        JSObject data = new JSObject();
                        data.put("transcript", transcript);
                        notifyListeners("speechResult", data);
                    } else {
                        JSObject err = new JSObject();
                        err.put("code", SpeechRecognizer.ERROR_NO_MATCH);
                        err.put("reason", "no_match");
                        notifyListeners("speechError", err);
                    }
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    String partial = extractBestTranscript(partialResults);
                    if (partial != null && !partial.isEmpty()) {
                        JSObject data = new JSObject();
                        data.put("transcript", partial);
                        notifyListeners("speechPartial", data);
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {}
            });

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language);
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());

            try {
                isListening = true;
                speechRecognizer.startListening(intent);
                JSObject res = new JSObject();
                res.put("started", true);
                call.resolve(res);
            } catch (Exception ex) {
                isListening = false;
                destroyRecognizerOnUiThread();
                JSObject err = new JSObject();
                err.put("code", SpeechRecognizer.ERROR_CLIENT);
                err.put("reason", "client_error");
                notifyListeners("speechError", err);

                JSObject res = new JSObject();
                res.put("started", false);
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            isListening = false;
            destroyRecognizerOnUiThread();
            emitState("idle");
            call.resolve();
        });
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                isListening = false;
                destroyRecognizerOnUiThread();
                emitState("idle");
            });
        }
    }

    @Override
    protected void handleOnDestroy() {
        super.handleOnDestroy();
        synchronized (ttsLock) {
            if (textToSpeech != null) {
                try {
                    textToSpeech.stop();
                    textToSpeech.shutdown();
                } catch (Exception ignored) {}
                textToSpeech = null;
                ttsReady = false;
            }
        }
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                isListening = false;
                destroyRecognizerOnUiThread();
            });
        }
    }

    private void destroyRecognizerOnUiThread() {
        if (speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
            } catch (Exception ignored) {}
            try {
                speechRecognizer.destroy();
            } catch (Exception ignored) {}
            speechRecognizer = null;
        }
    }

    private void emitState(String state) {
        JSObject data = new JSObject();
        data.put("state", state);
        notifyListeners("speechState", data);
    }

    private static String extractBestTranscript(Bundle bundle) {
        if (bundle == null) return "";
        ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty()) return "";
        String first = matches.get(0);
        return first != null ? first.trim() : "";
    }

    private static String mapSpeechErrorReason(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "insufficient_permissions";
            case SpeechRecognizer.ERROR_AUDIO:
                return "audio_capture";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "network";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "no_match";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "speech_timeout";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "busy";
            case 12: // ERROR_LANGUAGE_NOT_SUPPORTED (API 31+)
            case 13: // ERROR_LANGUAGE_UNAVAILABLE (API 31+)
                return "language_unavailable";
            default:
                return "client_error";
        }
    }
}
