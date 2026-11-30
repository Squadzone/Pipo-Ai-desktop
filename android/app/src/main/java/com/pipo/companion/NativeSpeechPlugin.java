package com.pipo.companion;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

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
