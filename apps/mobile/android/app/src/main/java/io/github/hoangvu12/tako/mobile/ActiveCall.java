package io.github.hoangvu12.tako.mobile;

import java.net.HttpURLConnection;

final class ActiveCall {

    private HttpURLConnection conn;
    private Thread reader;
    private boolean cancelled;

    synchronized boolean startReading(HttpURLConnection opened) {
        if (cancelled) return false;
        conn = opened;
        reader = Thread.currentThread();
        return true;
    }

    synchronized void doneReading() {
        reader = null;
    }

    synchronized HttpURLConnection cancel() {
        cancelled = true;
        if (reader != null) reader.interrupt();
        return conn;
    }
}
