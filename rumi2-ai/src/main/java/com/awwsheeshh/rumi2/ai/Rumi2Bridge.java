package com.awwsheeshh.rumi2.ai;

import android.content.Context;

/**
 * Plain-Java facade crossing the :rumi2-ai -> :app module boundary.
 * Ensures :app's Kotlin 1.9.22 compiler never sees Kotlin 2.x metadata or LiteRT-LM types.
 */
public final class Rumi2Bridge {
    public interface EventListener {
        void onEvent(String eventName, String payloadJson);
    }

    private Rumi2Bridge() {}

    public static void setEventListener(Context context, final EventListener listener) {
        Rumi2Controller controller = Rumi2Controller.getInstance(context);
        if (listener == null) {
            controller.setEventSink(null);
            return;
        }
        controller.setEventSink(new Rumi2Controller.EventSink() {
            @Override
            public void onEvent(String eventName, String payloadJson) {
                listener.onEvent(eventName, payloadJson);
            }
        });
    }

    public static String getStatusJson(Context context) {
        return Rumi2Controller.getInstance(context).statusJson().toString();
    }

    public static String selectProfile(Context context, String profileId) {
        return Rumi2Controller.getInstance(context).setSelectedProfile(profileId).toString();
    }

    public static String setBackend(Context context, String backend) {
        return Rumi2Controller.getInstance(context).setBackendPreference(backend).toString();
    }

    public static String startDownload(Context context) {
        return Rumi2Controller.getInstance(context).startDownload().toString();
    }

    public static String cancelDownload(Context context) {
        return Rumi2Controller.getInstance(context).cancelDownload().toString();
    }

    public static String deleteModel(Context context, String profileId) {
        return Rumi2Controller.getInstance(context).deleteModel(profileId).toString();
    }

    public static String ensureLoaded(Context context, String systemInstruction) {
        return Rumi2Controller.getInstance(context).ensureLoaded(systemInstruction).toString();
    }

    public static String unload(Context context) {
        return Rumi2Controller.getInstance(context).unload().toString();
    }

    public static String generate(Context context, String turnId, String prompt, String systemInstruction) {
        return Rumi2Controller.getInstance(context).generate(turnId, prompt, systemInstruction).toString();
    }

    public static String resetConversation(Context context, String systemInstruction) {
        return Rumi2Controller.getInstance(context).resetConversation(systemInstruction).toString();
    }

    public static String runBenchmark(Context context) {
        return Rumi2Controller.getInstance(context).runBenchmark().toString();
    }

    public static String cancelGeneration(Context context) {
        return Rumi2Controller.getInstance(context).cancelGeneration().toString();
    }
}
